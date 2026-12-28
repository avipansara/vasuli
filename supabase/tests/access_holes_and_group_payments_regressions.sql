-- Invitation, group and membership access, and paying from one group while the
-- pair also has balances elsewhere (20261225120000).
-- Run against LOCAL Supabase only, isolated transaction, rolls back.
BEGIN;

CREATE FUNCTION pg_temp.act_as(auth_id uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', jsonb_build_object('sub', auth_id, 'role', 'authenticated',
    'email', 'ahg-' || right(auth_id::text, 1) || '@example.invalid')::text, true)
$$;

CREATE FUNCTION pg_temp.expect_failure(stmt text, expected_message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    IF position(expected_message IN SQLERRM) = 0 THEN
      RAISE EXCEPTION 'Expected failure containing %, got %: %', expected_message, SQLERRM, stmt;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected failure but statement succeeded: %', stmt;
END;
$$;

CREATE FUNCTION pg_temp.pay(friend uuid, in_group uuid, payer uuid, amount numeric, expected numeric)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.commit_settlement_operation(gen_random_uuid(), friend, in_group, 'group', amount, 'USD', now(), expected,
    jsonb_build_array(jsonb_build_object('groupId', in_group, 'fromUserId', payer,
      'toUserId', CASE WHEN payer = friend THEN auth.uid() ELSE friend END, 'amount', amount, 'currency', 'USD')))
$$;

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous)
SELECT ('d1000000-0000-0000-0000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'ahg-' || n || '@example.invalid', now(), now(), false, false FROM generate_series(1, 4) n;
INSERT INTO public.users (id, name, email, auth_user_id)
SELECT id, 'AHG ' || right(id::text, 1), email, id FROM auth.users WHERE email LIKE 'ahg-%';

DO $$
DECLARE
  me       constant uuid := 'd1000000-0000-0000-0000-000000000001';
  friend   constant uuid := 'd1000000-0000-0000-0000-000000000002';
  stranger constant uuid := 'd1000000-0000-0000-0000-000000000003';
  pending  constant uuid := 'd1000000-0000-0000-0000-000000000004';
  strangers_group constant uuid := 'd1100000-0000-0000-0000-000000000001';
  empty_group     constant uuid := 'd1100000-0000-0000-0000-000000000002';
  invite uuid;
  my_group uuid;
  other_group uuid;
  e uuid;
  op uuid;
  receipt jsonb;
  n integer;
BEGIN
  INSERT INTO public.friendships (user_id, friend_id, status) VALUES
    (me, friend, 'accepted'), (me, pending, 'pending');
  INSERT INTO public.groups (id, name) VALUES (strangers_group, 'Not mine'), (empty_group, 'Abandoned');
  INSERT INTO public.group_members (group_id, user_id, role) VALUES (strangers_group, stranger, 'admin');

  PERFORM pg_temp.act_as(me);
  SET LOCAL ROLE authenticated;

  -- Invitations: identity columns are fixed, status and expiry are not.
  INSERT INTO public.invitations (inviter_id, invitee_email, expires_at)
  VALUES (me, 'ahg-1@example.invalid', now() + interval '1 day') RETURNING id INTO invite;
  PERFORM pg_temp.expect_failure(format('UPDATE public.invitations SET inviter_id = %L WHERE id = %L', stranger, invite), 'permission denied');
  PERFORM pg_temp.expect_failure(format('UPDATE public.invitations SET invitee_email = %L WHERE id = %L', 'x@example.invalid', invite), 'permission denied');
  UPDATE public.invitations SET status = 'declined', expires_at = now() + interval '2 days' WHERE id = invite;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'status update should still work'; END IF;

  -- Groups: other people's groups are hidden, including ones with no members.
  SELECT count(*) INTO n FROM public.groups WHERE id IN (strangers_group, empty_group);
  IF n <> 0 THEN RAISE EXCEPTION 'read % groups as a non-member', n; END IF;
  PERFORM pg_temp.expect_failure(format('INSERT INTO public.group_members (group_id, user_id, role) VALUES (%L, %L, ''admin'')', empty_group, me), 'row-level security');

  -- The app's create flow: insert returning, then join as admin, then add a friend.
  -- A forged created_by is ignored.
  INSERT INTO public.groups (name, created_by) VALUES ('Mine', stranger) RETURNING id INTO my_group;
  INSERT INTO public.group_members (group_id, user_id, role) VALUES (my_group, me, 'admin');
  INSERT INTO public.group_members (group_id, user_id) VALUES (my_group, friend);
  INSERT INTO public.groups (name) VALUES ('Mine too') RETURNING id INTO other_group;
  INSERT INTO public.group_members (group_id, user_id, role) VALUES (other_group, me, 'admin');
  INSERT INTO public.group_members (group_id, user_id) VALUES (other_group, friend);

  -- Admins add accepted friends only, and can't repoint a membership row.
  PERFORM pg_temp.expect_failure(format('INSERT INTO public.group_members (group_id, user_id) VALUES (%L, %L)', my_group, stranger), 'row-level security');
  PERFORM pg_temp.expect_failure(format('INSERT INTO public.group_members (group_id, user_id) VALUES (%L, %L)', my_group, pending), 'row-level security');
  PERFORM pg_temp.expect_failure(format('UPDATE public.group_members SET user_id = %L WHERE group_id = %L AND user_id = %L', stranger, my_group, friend), 'permission denied');
  UPDATE public.group_members SET role = 'admin' WHERE group_id = my_group AND user_id = friend;

  -- The other member reads the group; a stranger still doesn't.
  PERFORM pg_temp.act_as(friend);
  SELECT count(*) INTO n FROM public.groups WHERE id = my_group;
  IF n <> 1 THEN RAISE EXCEPTION 'member cannot read their group'; END IF;
  PERFORM pg_temp.act_as(stranger);
  SELECT count(*) INTO n FROM public.groups WHERE id = my_group;
  IF n <> 0 THEN RAISE EXCEPTION 'stranger read a group'; END IF;
  RESET ROLE;

  -- Balances for `me`: my_group -20, other_group +35, direct -5. Pair total +10,
  -- so the pair total and my_group point in opposite directions.
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (my_group, 'ahg', 20, 'USD', friend, friend, now()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type) VALUES (e, me, 20, 'exact');
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (other_group, 'ahg', 35, 'USD', me, me, now()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type) VALUES (e, friend, 35, 'exact');
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL, 'ahg', 5, 'USD', friend, friend, now()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type) VALUES (e, me, 5, 'exact');

  PERFORM pg_temp.act_as(me);
  SET LOCAL ROLE authenticated;

  PERFORM pg_temp.expect_failure(format('SELECT pg_temp.pay(%L, %L, %L, 5, -20)', friend, my_group, me), 'SETTLEMENT_STALE_BALANCE');
  PERFORM pg_temp.expect_failure(format('SELECT pg_temp.pay(%L, %L, %L, 21, 10)', friend, my_group, me), 'SETTLEMENT_ALLOCATION_OVER_BALANCE');
  PERFORM pg_temp.expect_failure(format('SELECT pg_temp.pay(%L, %L, %L, 5, 10)', friend, my_group, friend), 'SETTLEMENT_ALLOCATION_INVALID');

  receipt := pg_temp.pay(friend, my_group, me, 20, 10);
  op := (receipt->>'operationId')::uuid;
  IF receipt->>'direction' <> 'you_paid_friend' OR jsonb_array_length(receipt->'settlements') <> 1
     OR receipt->'settlements'->0->>'groupId' <> my_group::text OR receipt->'cancellations' <> '[]'::jsonb THEN
    RAISE EXCEPTION 'unexpected group receipt: %', receipt;
  END IF;
  RESET ROLE;
  IF private.settlement_pair_scope_balance(me, friend, my_group, 'USD') <> 0
     OR private.settlement_pair_scope_balance(me, friend, other_group, 'USD') <> 35
     OR private.settlement_pair_scope_balance(me, friend, NULL, 'USD') <> -5 THEN
    RAISE EXCEPTION 'group payment moved another balance';
  END IF;

  -- The payment can be deleted, by the receiver, at the new pair total (+30).
  PERFORM pg_temp.act_as(friend);
  SET LOCAL ROLE authenticated;
  IF public.reverse_settlement_operation(op, -30)->>'status' <> 'reversed' THEN RAISE EXCEPTION 'not reversed'; END IF;
  RESET ROLE;
  IF private.settlement_pair_scope_balance(me, friend, my_group, 'USD') <> -20 THEN
    RAISE EXCEPTION 'reversal did not restore the group balance';
  END IF;
END $$;

ROLLBACK;
