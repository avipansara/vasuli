-- Server-enforced outstanding-balance guards for group delete / member removal
-- (migration 20261209120000_group_balance_guards.sql).
--
-- Group delete is a soft delete (groups.deleted_at); member removal is a
-- group_members DELETE. Both are blocked at the table level for end-user
-- sessions while any pair is unsettled in any currency, so a direct PostgREST
-- write by an admin cannot bypass the check. Trusted sessions without an
-- end-user role (postgres / service_role, e.g. fixture purges) are not blocked.
--
-- Run against LOCAL Supabase only, isolated transaction, rolls back.
BEGIN;

-- Expect `stmt` to fail with exactly `expected_message`; run under the
-- caller's current role / JWT claims.
CREATE FUNCTION pg_temp.expect_guard(stmt text, expected_message text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'Expected guard % but statement succeeded: %', expected_message, stmt;
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> expected_message THEN
    RAISE EXCEPTION 'Expected guard %, got %: %', expected_message, SQLERRM, stmt;
  END IF;
END;
$$;

CREATE FUNCTION pg_temp.act_as(auth_id uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);
END;
$$;

DO $$
DECLARE
  a constant uuid := 'b9000000-0000-0000-0000-000000000001'; -- admin
  b constant uuid := 'b9000000-0000-0000-0000-000000000002';
  c constant uuid := 'b9000000-0000-0000-0000-000000000003';
  g_settled constant uuid := 'b9100000-0000-0000-0000-000000000001';
  g_unsettled constant uuid := 'b9100000-0000-0000-0000-000000000002';
  g_multi constant uuid := 'b9100000-0000-0000-0000-000000000003';
  g_cascade constant uuid := 'b9100000-0000-0000-0000-000000000004';
  g_purge constant uuid := 'b9100000-0000-0000-0000-000000000005';
  e uuid;
BEGIN
  INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous) VALUES
    (a,'authenticated','authenticated','gbg-a@example.invalid',now(),now(),false,false),
    (b,'authenticated','authenticated','gbg-b@example.invalid',now(),now(),false,false),
    (c,'authenticated','authenticated','gbg-c@example.invalid',now(),now(),false,false);
  INSERT INTO public.users (id, name, auth_user_id) VALUES
    (a,'GBG admin',a),(b,'GBG B',b),(c,'GBG C',c);

  INSERT INTO public.groups (id, name) VALUES
    (g_settled,'settled'),(g_unsettled,'unsettled'),(g_multi,'multi'),(g_cascade,'cascade'),(g_purge,'purge');
  INSERT INTO public.group_members (group_id, user_id, role) VALUES
    (g_settled,a,'admin'),(g_settled,b,'member'),
    (g_unsettled,a,'admin'),(g_unsettled,b,'member'),
    (g_multi,a,'admin'),(g_multi,b,'member'),(g_multi,c,'member'),
    (g_cascade,a,'admin'),(g_cascade,b,'member'),
    (g_purge,a,'admin'),(g_purge,b,'member');

  -- g_unsettled: A paid 20 USD split evenly -> B owes A 10 USD.
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (g_unsettled,'dinner',20,'USD',a,a,now()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e,a,10,'exact'),(e,b,10,'exact');

  -- g_purge: same unsettled shape, used for the trusted-session exemption.
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (g_purge,'dinner',20,'USD',a,a,now()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e,a,10,'exact'),(e,b,10,'exact');

  -- g_multi: B owes A 10 USD and 10 EUR; C is uninvolved.
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (g_multi,'usd',20,'USD',a,a,now()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e,a,10,'exact'),(e,b,10,'exact');
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (g_multi,'eur',20,'EUR',a,a,now()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e,a,10,'exact'),(e,b,10,'exact');

  -- g_cascade: unsettled, then fully settled by a cash payment.
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (g_cascade,'dinner',20,'GBP',a,a,now()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e,a,10,'exact'),(e,b,10,'exact');

  -- 1. Delete of a settled group (no activity) succeeds for its admin.
  PERFORM pg_temp.act_as(a);
  SET LOCAL ROLE authenticated;
  UPDATE public.groups SET deleted_at = now(), deleted_by = a WHERE id = g_settled;
  RESET ROLE;
  IF (SELECT deleted_at FROM public.groups WHERE id = g_settled) IS NULL THEN
    RAISE EXCEPTION 'A settled group could not be soft-deleted';
  END IF;
  -- ...and can be restored (the guard only watches NULL -> NOT NULL).
  SET LOCAL ROLE authenticated;
  UPDATE public.groups SET deleted_at = NULL, deleted_by = NULL WHERE id = g_settled;
  RESET ROLE;
  IF (SELECT deleted_at FROM public.groups WHERE id = g_settled) IS NOT NULL THEN
    RAISE EXCEPTION 'A soft-deleted group could not be restored';
  END IF;

  -- 2. Unsettled group: every direct-table path is blocked for the admin.
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect_guard(
    format('UPDATE public.groups SET deleted_at = now(), deleted_by = %L WHERE id = %L', a, g_unsettled),
    'GROUP_HAS_OUTSTANDING_BALANCES');
  PERFORM pg_temp.expect_guard(
    format('DELETE FROM public.groups WHERE id = %L', g_unsettled),
    'GROUP_HAS_OUTSTANDING_BALANCES');
  PERFORM pg_temp.expect_guard(
    format('DELETE FROM public.group_members WHERE group_id = %L AND user_id = %L', g_unsettled, b),
    'GROUP_MEMBER_HAS_OUTSTANDING_BALANCES');
  -- The creditor (admin removing themself) is blocked too.
  PERFORM pg_temp.expect_guard(
    format('DELETE FROM public.group_members WHERE group_id = %L AND user_id = %L', g_unsettled, a),
    'GROUP_MEMBER_HAS_OUTSTANDING_BALANCES');
  -- The debtor leaving themself is blocked.
  PERFORM pg_temp.act_as(b);
  PERFORM pg_temp.expect_guard(
    format('DELETE FROM public.group_members WHERE group_id = %L AND user_id = %L', g_unsettled, b),
    'GROUP_MEMBER_HAS_OUTSTANDING_BALANCES');
  RESET ROLE;
  IF (SELECT count(*) FROM public.group_members WHERE group_id = g_unsettled) <> 2
    OR (SELECT count(*) FROM public.groups WHERE id = g_unsettled AND deleted_at IS NULL) <> 1 THEN
    RAISE EXCEPTION 'A blocked write still changed the unsettled group';
  END IF;

  -- 3. Multi-currency: settle USD only; B still owes EUR and cannot be removed.
  INSERT INTO public.settlements (group_id, from_user_id, to_user_id, amount, currency, date)
  VALUES (g_multi, b, a, 10, 'USD', now());
  PERFORM pg_temp.act_as(a);
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect_guard(
    format('DELETE FROM public.group_members WHERE group_id = %L AND user_id = %L', g_multi, b),
    'GROUP_MEMBER_HAS_OUTSTANDING_BALANCES');
  PERFORM pg_temp.expect_guard(
    format('UPDATE public.groups SET deleted_at = now() WHERE id = %L', g_multi),
    'GROUP_HAS_OUTSTANDING_BALANCES');
  -- C owes nothing to anyone and is removable even though the group is not
  -- settled as a whole.
  DELETE FROM public.group_members WHERE group_id = g_multi AND user_id = c;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM public.group_members WHERE group_id = g_multi AND user_id = c) THEN
    RAISE EXCEPTION 'A settled member could not be removed from an unsettled group';
  END IF;

  -- Settle EUR too: B becomes removable and the group deletable.
  INSERT INTO public.settlements (group_id, from_user_id, to_user_id, amount, currency, date)
  VALUES (g_multi, b, a, 10, 'EUR', now());
  SET LOCAL ROLE authenticated;
  DELETE FROM public.group_members WHERE group_id = g_multi AND user_id = b;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM public.group_members WHERE group_id = g_multi AND user_id = b) THEN
    RAISE EXCEPTION 'A fully settled member could not be removed';
  END IF;

  -- g_unsettled: settle, then remove the (now settled) member.
  INSERT INTO public.settlements (group_id, from_user_id, to_user_id, amount, currency, date)
  VALUES (g_unsettled, b, a, 10, 'USD', now());
  SET LOCAL ROLE authenticated;
  DELETE FROM public.group_members WHERE group_id = g_unsettled AND user_id = b;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM public.group_members WHERE group_id = g_unsettled AND user_id = b) THEN
    RAISE EXCEPTION 'A member settled by a payment could not be removed';
  END IF;

  -- 4. Whole-group hard delete: blocked while unsettled, cascades once settled.
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect_guard(
    format('DELETE FROM public.groups WHERE id = %L', g_cascade),
    'GROUP_HAS_OUTSTANDING_BALANCES');
  RESET ROLE;
  INSERT INTO public.settlements (group_id, from_user_id, to_user_id, amount, currency, date)
  VALUES (g_cascade, b, a, 10, 'GBP', now());
  SET LOCAL ROLE authenticated;
  DELETE FROM public.groups WHERE id = g_cascade;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM public.groups WHERE id = g_cascade)
    OR EXISTS (SELECT 1 FROM public.group_members WHERE group_id = g_cascade) THEN
    RAISE EXCEPTION 'Deleting a settled group did not cascade through group_members';
  END IF;

  -- 5. The RPC keeps its member-only contract.
  PERFORM pg_temp.act_as(a);
  IF (SELECT count(*) FROM public.get_group_pair_totals(g_purge)) < 1 THEN
    RAISE EXCEPTION 'get_group_pair_totals lost its member rows';
  END IF;
  IF (SELECT group_amount FROM public.get_group_pair_totals(g_purge) LIMIT 1) NOT IN (10, -10) THEN
    RAISE EXCEPTION 'get_group_pair_totals returned an unexpected amount';
  END IF;
  PERFORM pg_temp.act_as(c);
  IF (SELECT count(*) FROM public.get_group_pair_totals(g_purge)) <> 0 THEN
    RAISE EXCEPTION 'get_group_pair_totals leaked rows to a non-member';
  END IF;

  -- 6. Trusted sessions (postgres / service_role, e.g. fixture purges) are not blocked.
  -- (a JWT subject is deliberately still set: the exemption is role-based.)
  DELETE FROM public.groups WHERE id = g_purge;
  IF EXISTS (SELECT 1 FROM public.groups WHERE id = g_purge)
    OR EXISTS (SELECT 1 FROM public.group_members WHERE group_id = g_purge) THEN
    RAISE EXCEPTION 'A trusted-session purge of an unsettled group was blocked';
  END IF;
END;
$$;

ROLLBACK;
