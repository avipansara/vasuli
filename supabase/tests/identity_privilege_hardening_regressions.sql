-- Identity, profile visibility, settlement, friendship, split and function
-- privilege hardening (migration
-- 20261213100000_identity_and_privilege_hardening.sql).
--
-- Each block reproduces an attack that worked before the migration.
-- Run against LOCAL Supabase only, isolated transaction, rolls back.
BEGIN;

-- @include supabase/tests/helpers/session.sql

DO $$
DECLARE
  attacker constant uuid := 'c1000000-0000-0000-0000-000000000001';
  victim   constant uuid := 'c1000000-0000-0000-0000-000000000002';
  friend   constant uuid := 'c1000000-0000-0000-0000-000000000003';
  stranger constant uuid := 'c1000000-0000-0000-0000-000000000004';
  newcomer constant uuid := 'c1000000-0000-0000-0000-000000000005';
  legacy   constant uuid := 'c1000000-0000-0000-0000-000000000006';
  profile_id uuid;
  g constant uuid := 'c1100000-0000-0000-0000-000000000001';
  victim_expense uuid;
  attacker_expense uuid;
  friendship_id uuid;
  n integer;
  result text;
  code text;
BEGIN
  INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous) VALUES
    (attacker,'authenticated','authenticated','iph-attacker@example.invalid',now(),now(),false,false),
    (victim,'authenticated','authenticated','iph-victim@example.invalid',now(),now(),false,false),
    (friend,'authenticated','authenticated','iph-friend@example.invalid',now(),now(),false,false),
    (stranger,'authenticated','authenticated','iph-stranger@example.invalid',now(),now(),false,false);
  INSERT INTO public.users (id, name, email, auth_user_id, push_token) VALUES
    (attacker,'IPH attacker','iph-attacker@example.invalid',attacker,NULL),
    (victim,'IPH victim','iph-victim@example.invalid',victim,'ExponentPushToken[victim]'),
    (friend,'IPH friend','iph-friend@example.invalid',friend,NULL),
    (stranger,'IPH stranger','iph-stranger@example.invalid',stranger,NULL);

  INSERT INTO public.friendships (user_id, friend_id, status) VALUES (victim, friend, 'accepted');
  INSERT INTO public.groups (id, name) VALUES (g, 'iph group');
  INSERT INTO public.group_members (group_id, user_id, role) VALUES (g, victim, 'admin'), (g, friend, 'member');

  INSERT INTO public.expenses (description, amount, currency, paid_by, created_by, date)
  VALUES ('victim private dinner', 50, 'USD', victim, victim, now()) RETURNING id INTO victim_expense;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (victim_expense, victim, 25, 'exact'), (victim_expense, friend, 25, 'exact');

  -- 0. A first sign-in creates its profile and reads it back in the same
  --    statement, as the app's insert().select() does.
  INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous) VALUES
    (newcomer,'authenticated','authenticated','iph-newcomer@example.invalid',now(),now(),false,false),
    (legacy,'authenticated','authenticated','iph-legacy@example.invalid',now(),now(),false,false);
  INSERT INTO public.users (id, name, email) VALUES (legacy, 'IPH legacy', 'iph-legacy@example.invalid');
  PERFORM pg_temp.act_as(newcomer, 'iph-newcomer@example.invalid');
  SET LOCAL ROLE authenticated;
  INSERT INTO public.users (name, email, auth_user_id, is_active)
  VALUES ('IPH newcomer', 'iph-newcomer@example.invalid', newcomer, true) RETURNING id INTO profile_id;
  SELECT count(*) INTO n FROM public.users;
  IF profile_id IS NULL OR n <> 1 THEN
    RAISE EXCEPTION 'A new user should see exactly their own profile, saw %', n;
  END IF;
  RESET ROLE;
  -- ...and an unclaimed legacy profile can be claimed the same way.
  PERFORM pg_temp.act_as(legacy, 'iph-legacy@example.invalid');
  SET LOCAL ROLE authenticated;
  UPDATE public.users SET auth_user_id = legacy WHERE id = legacy AND auth_user_id IS NULL
  RETURNING id INTO profile_id;
  IF profile_id IS DISTINCT FROM legacy THEN RAISE EXCEPTION 'Legacy profile was not claimed'; END IF;
  RESET ROLE;

  -- 1. Changing your own profile email to someone else's is rejected.
  PERFORM pg_temp.act_as(attacker, 'iph-attacker@example.invalid');
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect_error(
    format('UPDATE public.users SET email = %L WHERE id = %L', 'iph-victim@example.invalid', attacker),
    'USER_EMAIL_MUST_MATCH_SIGN_IN');
  -- ...and a second profile row with someone else's email cannot be inserted.
  PERFORM pg_temp.expect_error(
    format('INSERT INTO public.users (name, email, auth_user_id) VALUES (%L, %L, %L)',
      'dup', 'iph-victim@example.invalid', attacker));
  RESET ROLE;

  -- 2. A row whose email already matches the victim (planted before the fix)
  --    grants nothing: the bridge uses the verified JWT email only.
  UPDATE public.users SET email = 'iph-victim@example.invalid' WHERE id = attacker;
  PERFORM pg_temp.act_as(attacker, 'iph-attacker@example.invalid');
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.expenses WHERE id = victim_expense;
  IF n <> 0 THEN RAISE EXCEPTION 'Attacker with a planted email can read the victim''s expense'; END IF;
  SELECT count(*) INTO n FROM public.expense_splits WHERE expense_id = victim_expense;
  IF n <> 0 THEN RAISE EXCEPTION 'Attacker with a planted email can read the victim''s splits'; END IF;
  PERFORM pg_temp.expect_error(format(
    'INSERT INTO public.expenses (description, amount, currency, paid_by, created_by, date) VALUES (%L, 1, %L, %L, %L, now())',
    'forged', 'USD', victim, victim));
  RESET ROLE;
  -- The victim, whose verified email matches, still cannot act as the
  -- attacker's already-linked row.
  PERFORM pg_temp.act_as(victim, 'iph-victim@example.invalid');
  SET LOCAL ROLE authenticated;
  IF private.can_act_as_user(attacker::text) THEN
    RAISE EXCEPTION 'Email bridge still matches a row linked to another auth user';
  END IF;
  RESET ROLE;
  UPDATE public.users SET email = 'iph-attacker@example.invalid' WHERE id = attacker;

  -- 3. Profiles are visible only to people you share something with.
  PERFORM pg_temp.act_as(stranger, 'iph-stranger@example.invalid');
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.users WHERE id = victim;
  IF n <> 0 THEN RAISE EXCEPTION 'A stranger can read another user''s profile (email, phone, push token)'; END IF;
  SELECT count(*) INTO n FROM public.users WHERE id = stranger;
  IF n <> 1 THEN RAISE EXCEPTION 'A user cannot read their own profile'; END IF;
  -- Exact-email lookup still works and exposes no phone or push token.
  SELECT count(*) INTO n FROM public.find_user_by_email('  IPH-Victim@example.invalid ');
  IF n <> 1 THEN RAISE EXCEPTION 'find_user_by_email did not find an exact (case-insensitive) match'; END IF;
  SELECT count(*) INTO n FROM public.find_user_by_email('iph-v%');
  IF n <> 0 THEN RAISE EXCEPTION 'find_user_by_email treats wildcards as patterns'; END IF;
  SELECT count(*) INTO n FROM public.get_invite_profile(victim);
  IF n <> 1 THEN RAISE EXCEPTION 'get_invite_profile did not return the inviter'; END IF;
  RESET ROLE;

  PERFORM pg_temp.act_as(friend, 'iph-friend@example.invalid');
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM public.users WHERE id = victim;
  IF n <> 1 THEN RAISE EXCEPTION 'A friend cannot read the victim''s profile'; END IF;
  RESET ROLE;

  -- 4. Settlements cannot be written directly.
  PERFORM pg_temp.act_as(friend, 'iph-friend@example.invalid');
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect_error(format(
    'INSERT INTO public.settlements (from_user_id, to_user_id, amount, currency, date) VALUES (%L, %L, 25, %L, now())',
    friend, victim, 'USD'));
  RESET ROLE;

  -- 5. Friendships: no self-accepted rows, only the recipient can accept.
  PERFORM pg_temp.act_as(stranger, 'iph-stranger@example.invalid');
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect_error(format(
    'INSERT INTO public.friendships (user_id, friend_id, status) VALUES (%L, %L, %L)', stranger, victim, 'accepted'));
  INSERT INTO public.friendships (user_id, friend_id, status) VALUES (stranger, victim, 'pending')
  RETURNING id INTO friendship_id;
  PERFORM pg_temp.expect_error(
    format('UPDATE public.friendships SET status = %L WHERE id = %L', 'accepted', friendship_id),
    'FRIENDSHIP_TRANSITION_NOT_ALLOWED');
  RESET ROLE;

  PERFORM pg_temp.act_as(victim, 'iph-victim@example.invalid');
  SET LOCAL ROLE authenticated;
  UPDATE public.friendships SET status = 'declined' WHERE id = friendship_id;
  RESET ROLE;

  -- A declined requester cannot force acceptance through an invite link
  -- without the victim's code: it becomes a new request instead.
  PERFORM pg_temp.act_as(stranger, 'iph-stranger@example.invalid');
  SET LOCAL ROLE authenticated;
  result := public.accept_friend_invite(victim, NULL, NULL);
  IF result <> 'requested' THEN RAISE EXCEPTION 'Invite without a code returned %', result; END IF;
  result := public.accept_friend_invite(victim, NULL, 'not-the-code');
  IF result <> 'requested' THEN RAISE EXCEPTION 'Invite with a wrong code returned %', result; END IF;
  RESET ROLE;
  IF (SELECT status FROM public.friendships WHERE id = friendship_id) <> 'pending' THEN
    RAISE EXCEPTION 'Invite without a code changed the friendship to %',
      (SELECT status FROM public.friendships WHERE id = friendship_id);
  END IF;

  -- The victim's own code is an invitation.
  PERFORM pg_temp.act_as(victim, 'iph-victim@example.invalid');
  SET LOCAL ROLE authenticated;
  code := public.get_my_friend_invite_code();
  IF code IS NULL OR length(code) < 20 THEN RAISE EXCEPTION 'Invite code missing or too short'; END IF;
  IF public.get_my_friend_invite_code() <> code THEN RAISE EXCEPTION 'Invite code is not stable'; END IF;
  RESET ROLE;
  PERFORM pg_temp.act_as(stranger, 'iph-stranger@example.invalid');
  SET LOCAL ROLE authenticated;
  result := public.accept_friend_invite(victim, NULL, code);
  IF result <> 'accepted' THEN RAISE EXCEPTION 'Invite with the right code returned %', result; END IF;
  RESET ROLE;
  IF (SELECT status FROM public.friendships WHERE id = friendship_id) <> 'accepted' THEN
    RAISE EXCEPTION 'Invite with the right code did not accept the friendship';
  END IF;
  -- Rotating the code invalidates the old one.
  PERFORM pg_temp.act_as(victim, 'iph-victim@example.invalid');
  SET LOCAL ROLE authenticated;
  IF public.get_my_friend_invite_code(true) = code THEN RAISE EXCEPTION 'Rotation kept the old code'; END IF;
  RESET ROLE;

  -- An email invitation addressed to the caller is consent; one addressed to
  -- someone else is not.
  INSERT INTO public.invitations (inviter_id, invitee_email, status)
  VALUES (attacker, 'iph-friend@example.invalid', 'pending');
  PERFORM pg_temp.act_as(stranger, 'iph-stranger@example.invalid');
  SET LOCAL ROLE authenticated;
  result := public.accept_friend_invite(attacker, NULL, NULL);
  IF result <> 'requested' THEN RAISE EXCEPTION 'Someone else''s email invitation returned %', result; END IF;
  RESET ROLE;
  PERFORM pg_temp.act_as(friend, 'iph-friend@example.invalid');
  SET LOCAL ROLE authenticated;
  result := public.accept_friend_invite(attacker, NULL, NULL);
  IF result <> 'accepted' THEN RAISE EXCEPTION 'Own email invitation returned %', result; END IF;
  RESET ROLE;
  IF (SELECT status FROM public.invitations WHERE inviter_id = attacker AND invitee_email = 'iph-friend@example.invalid') <> 'accepted' THEN
    RAISE EXCEPTION 'Accepting through an email invitation did not mark it accepted';
  END IF;
  DELETE FROM public.friendships WHERE (user_id = attacker AND friend_id = friend) OR (user_id = friend AND friend_id = attacker);
  DELETE FROM public.friendships WHERE user_id = stranger AND friend_id = attacker;

  -- 6. Splits cannot put debts on strangers.
  PERFORM pg_temp.act_as(attacker, 'iph-attacker@example.invalid');
  SET LOCAL ROLE authenticated;
  INSERT INTO public.expenses (description, amount, currency, paid_by, created_by, date)
  VALUES ('attacker expense', 40, 'USD', attacker, attacker, now()) RETURNING id INTO attacker_expense;
  PERFORM pg_temp.expect_error(format(
    'INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type) VALUES (%L, %L, 20, %L)',
    attacker_expense, victim, 'exact'));
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (attacker_expense, attacker, 40, 'exact');
  RESET ROLE;

  -- Friends and group members can still be split with.
  PERFORM pg_temp.act_as(victim, 'iph-victim@example.invalid');
  SET LOCAL ROLE authenticated;
  INSERT INTO public.expenses (description, amount, currency, paid_by, created_by, date)
  VALUES ('with friend', 30, 'USD', victim, victim, now()) RETURNING id INTO victim_expense;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (victim_expense, victim, 15, 'exact'), (victim_expense, friend, 15, 'exact');
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (g, 'group', 30, 'USD', victim, victim, now()) RETURNING id INTO victim_expense;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (victim_expense, victim, 15, 'exact'), (victim_expense, friend, 15, 'exact');
  RESET ROLE;
END;
$$;

-- 7. Function privileges. No SECURITY DEFINER function in public is callable
--    by anon, and account deletion is service-role only.
DO $$
DECLARE
  offenders text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.proname) INTO offenders
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE');
  IF offenders IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY DEFINER functions executable by anon: %', offenders;
  END IF;

  IF has_function_privilege('authenticated', 'public.delete_account_data(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'delete_account_data is executable by authenticated';
  END IF;
  IF has_table_privilege('authenticated', 'public.settlements', 'INSERT')
     OR has_table_privilege('authenticated', 'public.settlements', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.settlements', 'DELETE') THEN
    RAISE EXCEPTION 'authenticated can still write public.settlements directly';
  END IF;
END;
$$;

-- Server-side writes (service_role has no USAGE on schema private) are not
-- blocked by the profile guard: it must check the role before calling any
-- private function.
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$
DECLARE probe uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.users (id, name, email) VALUES (probe, 'Service probe', 'service-probe@example.invalid');
  UPDATE public.users SET email = 'service-probe-2@example.invalid' WHERE id = probe;
  DELETE FROM public.users WHERE id = probe;
END;
$$;
RESET ROLE;

ROLLBACK;
