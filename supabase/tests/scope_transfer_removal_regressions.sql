-- Scope-transfer removal regressions (20261209140000_remove_scope_transfers).
-- Proves (1) the compatibility layer kept for app <= v1.0.31 still behaves,
-- (2) the transfer table is read-only for every API role, and (3) the
-- rewritten balance/read RPCs return the expected values on a fixture with
-- direct and group expenses, payments, cancellations and a reversal.
-- Run against LOCAL Supabase only, isolated transaction, rolls back:
--   supabase test db
BEGIN;

CREATE TEMP TABLE _rm_ids (
  actor UUID, friend UUID, other UUID, group_one UUID, group_two UUID
) ON COMMIT DROP;
INSERT INTO _rm_ids VALUES (
  'c1000000-0000-0000-0000-000000000001',
  'c1000000-0000-0000-0000-000000000002',
  'c1000000-0000-0000-0000-000000000003',
  'd1000000-0000-0000-0000-000000000001',
  'd1000000-0000-0000-0000-000000000002'
);
GRANT SELECT ON _rm_ids TO authenticated, service_role;

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous)
SELECT actor, 'authenticated', 'authenticated', 'rm-actor@example.invalid', NOW(), NOW(), false, false FROM _rm_ids
UNION ALL SELECT friend, 'authenticated', 'authenticated', 'rm-friend@example.invalid', NOW(), NOW(), false, false FROM _rm_ids
UNION ALL SELECT other, 'authenticated', 'authenticated', 'rm-other@example.invalid', NOW(), NOW(), false, false FROM _rm_ids;
INSERT INTO public.users (id, name, auth_user_id, created_at)
SELECT actor, 'RM actor', actor, NOW() FROM _rm_ids
UNION ALL SELECT friend, 'RM friend', friend, NOW() FROM _rm_ids
UNION ALL SELECT other, 'RM other', other, NOW() FROM _rm_ids;
INSERT INTO public.friendships (user_id, friend_id, status)
SELECT actor, friend, 'accepted' FROM _rm_ids;
INSERT INTO public.groups (id, name)
SELECT group_one, 'RM one' FROM _rm_ids UNION ALL SELECT group_two, 'RM two' FROM _rm_ids;
INSERT INTO public.group_members (group_id, user_id, role)
SELECT group_one, actor, 'admin' FROM _rm_ids UNION ALL SELECT group_one, friend, 'member' FROM _rm_ids
UNION ALL SELECT group_one, other, 'member' FROM _rm_ids
UNION ALL SELECT group_two, actor, 'admin' FROM _rm_ids UNION ALL SELECT group_two, friend, 'member' FROM _rm_ids;

-- Actor view: direct -25, group one +20 (other owes 20 too), group two -4;
-- total -9.
DO $$ DECLARE f _rm_ids%ROWTYPE; e UUID;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL, 'rm direct', 40, 'USD', f.friend, f.friend, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 25, 'exact'), (e, f.friend, 15, 'exact');
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (f.group_one, 'rm group one', 60, 'USD', f.actor, f.actor, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 20, 'exact'), (e, f.friend, 20, 'exact'), (e, f.other, 20, 'exact');
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (f.group_two, 'rm group two', 10, 'USD', f.friend, f.friend, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 4, 'exact'), (e, f.friend, 6, 'exact');
END $$;

-- ---------------------------------------------------------------------------
-- Catalog: the transfer machinery is gone, the stubs and the table remain.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger
             WHERE tgrelid = 'public.settlement_scope_transfers'::regclass AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'settlement_scope_transfers still has triggers';
  END IF;
  IF to_regprocedure('public.validate_settlement_scope_transfer()') IS NOT NULL THEN
    RAISE EXCEPTION 'validate_settlement_scope_transfer still exists';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private')
      AND p.prosrc ~ 'settlement_scope_transfers|backfilled_transfer_id'
  ) THEN
    RAISE EXCEPTION 'a function still reads the retired transfer table or backfill marker: %',
      (SELECT string_agg(p.oid::regprocedure::text, ', ')
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('public', 'private')
         AND p.prosrc ~ 'settlement_scope_transfers|backfilled_transfer_id');
  END IF;
  -- Compat for older Realtime subscriptions: the table stays published.
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                 WHERE pubname = 'supabase_realtime' AND tablename = 'settlement_scope_transfers') THEN
    RAISE EXCEPTION 'settlement_scope_transfers left the realtime publication too early';
  END IF;
  -- No API role can write; the stubs keep their original row type.
  IF has_table_privilege('authenticated', 'public.settlement_scope_transfers', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('anon', 'public.settlement_scope_transfers', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('service_role', 'public.settlement_scope_transfers', 'INSERT')
     OR has_table_privilege('service_role', 'public.settlement_scope_transfers', 'UPDATE')
     OR has_table_privilege('service_role', 'public.settlement_scope_transfers', 'DELETE')
     OR has_table_privilege('service_role', 'public.settlement_scope_transfers', 'TRUNCATE') THEN
    RAISE EXCEPTION 'an API role can still write settlement_scope_transfers';
  END IF;
  IF pg_get_function_result('public.get_friend_scope_transfers(uuid)'::regprocedure)
       IS DISTINCT FROM 'TABLE(id uuid, operation_id uuid, group_id uuid, from_user_id uuid, to_user_id uuid, currency text, signed_group_balance_delta numeric, note text, is_reversal boolean, created_at timestamp with time zone)'
     OR pg_get_function_result('public.get_group_scope_transfers(uuid)'::regprocedure)
       IS DISTINCT FROM 'TABLE(id uuid, operation_id uuid, group_id uuid, from_user_id uuid, to_user_id uuid, currency text, signed_group_balance_delta numeric, note text, is_reversal boolean, created_at timestamp with time zone)' THEN
    RAISE EXCEPTION 'scope-transfer stubs changed their row type';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.get_friend_scope_transfers(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.get_group_scope_transfers(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_friend_scope_transfers(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_group_scope_transfers(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'scope-transfer stub grants changed';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Compat: stubs are callable by authenticated and return nothing.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::TEXT, 'role', 'authenticated')::TEXT, true) FROM _rm_ids;
DO $$ DECLARE f _rm_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  IF EXISTS (SELECT 1 FROM public.get_friend_scope_transfers(f.friend))
     OR EXISTS (SELECT 1 FROM public.get_group_scope_transfers(f.group_one))
     OR EXISTS (SELECT 1 FROM public.get_friend_scope_transfers(gen_random_uuid()))
     OR EXISTS (SELECT 1 FROM public.get_group_scope_transfers(gen_random_uuid())) THEN
    RAISE EXCEPTION 'scope-transfer stubs returned rows';
  END IF;
END $$;

-- Direct inserts through the API roles are rejected.
DO $$ DECLARE f _rm_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  BEGIN
    INSERT INTO public.settlement_scope_transfers (operation_id, group_id, from_user_id, to_user_id, currency, signed_group_balance_delta)
    VALUES (gen_random_uuid(), f.group_one, f.actor, f.friend, 'USD', 5);
    RAISE EXCEPTION 'authenticated insert into settlement_scope_transfers was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ DECLARE f _rm_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  BEGIN
    INSERT INTO public.settlement_scope_transfers (operation_id, group_id, from_user_id, to_user_id, currency, signed_group_balance_delta)
    VALUES (gen_random_uuid(), f.group_one, f.actor, f.friend, 'USD', 5);
    RAISE EXCEPTION 'service_role insert into settlement_scope_transfers was accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- Base balances.
DO $$ DECLARE f _rm_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  IF private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'USD') <> -25
     OR private.settlement_pair_scope_balance(f.actor, f.friend, f.group_one, 'USD') <> 20
     OR private.settlement_pair_scope_balance(f.actor, f.friend, f.group_two, 'USD') <> -4
     OR private.settlement_pair_scope_balance(f.actor, f.other, f.group_one, 'USD') <> 20
     OR private.settlement_pair_scope_balance(f.friend, f.actor, NULL, 'USD') <> 25 THEN
    RAISE EXCEPTION 'base balances are incorrect';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Compat: commit_settlement_operation and the retired p_transfers argument.
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::TEXT, 'role', 'authenticated')::TEXT, true) FROM _rm_ids;
DO $$
DECLARE f _rm_ids%ROWTYPE; allocs JSONB; r JSONB;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  allocs := jsonb_build_array(jsonb_build_object(
    'groupId', NULL, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 3, 'currency', 'USD'));
  -- A non-empty p_transfers (named, as app < v1.0.24 sends it) is rejected
  -- with the frozen error and persists nothing.
  BEGIN
    PERFORM public.commit_settlement_operation(
      p_payment_intent_id => 'e1000000-0000-0000-0000-000000000001', p_friend_id => f.friend,
      p_group_id => NULL, p_mode => 'all_balances', p_amount => 3, p_currency => 'USD',
      p_date => NOW(), p_expected_balance => -9, p_allocations => allocs,
      p_transfers => jsonb_build_array(jsonb_build_object(
        'groupId', f.group_one, 'fromUserId', f.friend, 'toUserId', f.actor,
        'currency', 'USD', 'signedGroupBalanceDelta', -20)));
    RAISE EXCEPTION 'non-empty p_transfers was accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'SETTLEMENT_TRANSFERS_FROZEN' THEN RAISE; END IF; END;
  -- A non-array p_transfers keeps its original error.
  BEGIN
    PERFORM public.commit_settlement_operation(
      'e1000000-0000-0000-0000-000000000002', f.friend, NULL, 'all_balances', 3, 'USD', NOW(), -9,
      allocs, '{}'::jsonb);
    RAISE EXCEPTION 'object p_transfers was accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'SETTLEMENT_TRANSFERS_INVALID' THEN RAISE; END IF; END;
  -- The zero-net entry point validates as before, then always raises the
  -- frozen error.
  BEGIN
    PERFORM public.commit_zero_net_settlement_operation(
      'e1000000-0000-0000-0000-000000000003', f.friend, 'USD', NOW(), 0,
      jsonb_build_array(jsonb_build_object('groupId', f.group_one, 'fromUserId', f.friend,
        'toUserId', f.actor, 'currency', 'USD', 'signedGroupBalanceDelta', 5)));
    RAISE EXCEPTION 'zero-net commit was accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'SETTLEMENT_TRANSFERS_FROZEN' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.commit_zero_net_settlement_operation(
      'e1000000-0000-0000-0000-000000000004', f.friend, 'USD', NOW(), 0, '[]'::jsonb);
    RAISE EXCEPTION 'empty zero-net commit was accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'SETTLEMENT_TRANSFERS_REQUIRED' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.commit_zero_net_settlement_operation(
      'e1000000-0000-0000-0000-000000000005', f.friend, 'USD', NOW(), 1, '[]'::jsonb);
    RAISE EXCEPTION 'stale zero-net commit was accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'SETTLEMENT_STALE_BALANCE' THEN RAISE; END IF; END;

  -- Omitted p_transfers (current clients) works and the receipt keeps the
  -- empty 'transfers' key old parsers read.
  r := public.commit_settlement_operation(
    p_payment_intent_id => 'e1000000-0000-0000-0000-000000000010', p_friend_id => f.friend,
    p_group_id => NULL, p_mode => 'all_balances', p_amount => 3, p_currency => 'USD',
    p_date => NOW(), p_expected_balance => -9, p_allocations => allocs);
  IF (r->>'reused')::BOOLEAN OR jsonb_array_length(r->'settlements') <> 1
     OR NOT (r ? 'transfers') OR jsonb_array_length(r->'transfers') <> 0
     OR jsonb_array_length(r->'cancellations') <> 0 THEN
    RAISE EXCEPTION 'omitted p_transfers receipt is invalid: %', r;
  END IF;
  -- An empty p_transfers array is ignored, and a retry reuses the receipt.
  r := public.commit_settlement_operation(
    'e1000000-0000-0000-0000-000000000011', f.friend, NULL, 'all_balances', 1, 'USD', NOW(), -6,
    jsonb_build_array(jsonb_build_object(
      'groupId', NULL, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 1, 'currency', 'USD')),
    '[]'::jsonb, '[]'::jsonb);
  IF (r->>'reused')::BOOLEAN OR jsonb_array_length(r->'settlements') <> 1 OR jsonb_array_length(r->'transfers') <> 0 THEN
    RAISE EXCEPTION 'empty p_transfers receipt is invalid: %', r;
  END IF;
  r := public.commit_settlement_operation(
    'e1000000-0000-0000-0000-000000000011', f.friend, NULL, 'all_balances', 1, 'USD', NOW(), -6,
    jsonb_build_array(jsonb_build_object(
      'groupId', NULL, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 1, 'currency', 'USD')),
    '[]'::jsonb, '[]'::jsonb);
  IF NOT (r->>'reused')::BOOLEAN THEN RAISE EXCEPTION 'retry did not reuse the receipt: %', r; END IF;
END $$;
RESET ROLE;

-- After two partial payments (3 + 1): direct -21, group one +20, group two -4.
DO $$ DECLARE f _rm_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  IF private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'USD') <> -21
     OR private.settlement_pair_scope_balance(f.actor, f.friend, f.group_one, 'USD') <> 20
     OR private.settlement_pair_scope_balance(f.actor, f.friend, f.group_two, 'USD') <> -4 THEN
    RAISE EXCEPTION 'post-partial balances are incorrect';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::TEXT, 'role', 'authenticated')::TEXT, true) FROM _rm_ids;
DO $$
DECLARE f _rm_ids%ROWTYPE; rel JSONB; detail JSONB; pair RECORD; n INTEGER;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  SELECT home.relationship INTO rel FROM public.get_friend_home_relationships() home WHERE home.id = f.friend;
  IF (rel->>'directBalance')::NUMERIC <> -21
     OR (SELECT (item->>'amount')::NUMERIC FROM jsonb_array_elements(rel->'groupBalances') item
         WHERE item->>'groupId' = f.group_one::TEXT) <> 20
     OR (SELECT (item->>'amount')::NUMERIC FROM jsonb_array_elements(rel->'groupBalances') item
         WHERE item->>'groupId' = f.group_two::TEXT) <> -4
     OR (rel->'totalsByCurrency'->0->>'amount')::NUMERIC <> -5 THEN
    RAISE EXCEPTION 'home relationship after partials is incorrect: %', rel;
  END IF;
  IF (SELECT s.your_balance FROM public.get_groups_home_summaries() s WHERE s.id = f.group_one) <> 40
     OR (SELECT s.your_balance FROM public.get_groups_home_summaries() s WHERE s.id = f.group_two) <> -4 THEN
    RAISE EXCEPTION 'groups home summaries after partials are incorrect';
  END IF;
  SELECT * INTO pair FROM public.get_group_pair_totals(f.group_one) t
  WHERE t.user_a = f.actor AND t.user_b = f.friend;
  IF pair.group_amount <> 20 OR pair.direct_amount <> -21 OR pair.from_user_id <> f.actor
     OR pair.to_user_id <> f.friend OR pair.amount <> 1 THEN
    RAISE EXCEPTION 'group pair totals after partials are incorrect: %', pair;
  END IF;
  detail := public.get_friend_detail_read_model(f.friend);
  IF (detail->'friend'->>'balance')::NUMERIC <> -21 OR jsonb_array_length(detail->'settlements') <> 2
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(detail->'settlements') s WHERE s ? 'backfilledTransferId') THEN
    RAISE EXCEPTION 'friend detail after partials is incorrect: %', detail;
  END IF;
  SELECT COUNT(*) INTO n FROM public.get_friend_settlement_operations(f.friend);
  IF n <> 2 THEN RAISE EXCEPTION 'expected 2 friend operations, got %', n; END IF;
  SELECT COUNT(*) INTO n FROM public.get_group_settlement_operations(f.group_one);
  IF n <> 0 THEN RAISE EXCEPTION 'direct-only operations leaked into the group list, got %', n; END IF;
END $$;

-- Full settlement of the remaining 5: cash 5 direct, cancel 20 (group one) and
-- 4 (group two). Planner order is smallest absolute balance first.
DO $$
DECLARE f _rm_ids%ROWTYPE; r JSONB;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  r := public.commit_settlement_operation(
    'e1000000-0000-0000-0000-000000000020', f.friend, NULL, 'all_balances', 5, 'USD', NOW(), -5,
    jsonb_build_array(jsonb_build_object(
      'groupId', NULL, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 5, 'currency', 'USD')),
    '[]'::jsonb,
    jsonb_build_array(
      jsonb_build_object('groupId', f.group_two, 'amount', 4, 'currency', 'USD'),
      jsonb_build_object('groupId', f.group_one, 'amount', 20, 'currency', 'USD')));
  IF jsonb_array_length(r->'cancellations') <> 2 OR jsonb_array_length(r->'transfers') <> 0
     OR jsonb_array_length(r->'affectedGroupIds') <> 2 THEN
    RAISE EXCEPTION 'full settlement receipt is invalid: %', r;
  END IF;
  CREATE TEMP TABLE _rm_full_op ON COMMIT DROP AS SELECT (r->>'operationId')::UUID AS id;
END $$;
RESET ROLE;
GRANT SELECT ON _rm_full_op TO authenticated;

DO $$ DECLARE f _rm_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  IF private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'USD') <> 0
     OR private.settlement_pair_scope_balance(f.actor, f.friend, f.group_one, 'USD') <> 0
     OR private.settlement_pair_scope_balance(f.actor, f.friend, f.group_two, 'USD') <> 0
     OR private.settlement_pair_scope_balance(f.actor, f.other, f.group_one, 'USD') <> 20 THEN
    RAISE EXCEPTION 'full settlement balances are incorrect';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::TEXT, 'role', 'authenticated')::TEXT, true) FROM _rm_ids;
DO $$
DECLARE f _rm_ids%ROWTYPE; rel JSONB; pair RECORD; op RECORD;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  SELECT home.relationship INTO rel FROM public.get_friend_home_relationships() home WHERE home.id = f.friend;
  IF (rel->>'directBalance')::NUMERIC <> 0
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(rel->'groupBalances') item
                WHERE (item->>'amount')::NUMERIC <> 0)
     OR (rel->'settleableTotal') IS NOT NULL AND rel->'settleableTotal' <> 'null'::JSONB THEN
    RAISE EXCEPTION 'home relationship after full settlement is incorrect: %', rel;
  END IF;
  -- Group one still carries the other member's 20 for the viewer; the friend
  -- pair's 20 was cancelled.
  IF (SELECT s.your_balance FROM public.get_groups_home_summaries() s WHERE s.id = f.group_one) <> 20
     OR (SELECT s.your_balance FROM public.get_groups_home_summaries() s WHERE s.id = f.group_two) <> 0 THEN
    RAISE EXCEPTION 'groups home summaries after full settlement are incorrect';
  END IF;
  SELECT * INTO pair FROM public.get_group_pair_totals(f.group_one) t
  WHERE t.user_a = f.actor AND t.user_b = f.friend;
  IF pair.group_amount <> 0 OR pair.direct_amount <> 0 OR pair.amount <> 0 THEN
    RAISE EXCEPTION 'group pair totals after full settlement are incorrect: %', pair;
  END IF;
  SELECT * INTO STRICT op FROM public.get_group_settlement_operations(f.group_one) o
  WHERE o.operation_id = (SELECT id FROM _rm_full_op);
  IF op.status <> 'committed' OR op.local_payment_amount <> 0 OR jsonb_array_length(op.cancellations) <> 1 THEN
    RAISE EXCEPTION 'group operation list after full settlement is incorrect: %', op;
  END IF;
END $$;

-- Reversal restores every scope, mirrors the cancellations, and writes no
-- transfer rows.
DO $$
DECLARE r JSONB;
BEGIN
  r := public.reverse_settlement_operation((SELECT id FROM _rm_full_op), 0);
  IF r->>'status' <> 'reversed' OR (r->>'reused')::BOOLEAN THEN
    RAISE EXCEPTION 'reversal failed: %', r;
  END IF;
END $$;
RESET ROLE;

DO $$
DECLARE f _rm_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  IF private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'USD') <> -21
     OR private.settlement_pair_scope_balance(f.actor, f.friend, f.group_one, 'USD') <> 20
     OR private.settlement_pair_scope_balance(f.actor, f.friend, f.group_two, 'USD') <> -4
     OR (SELECT COUNT(*) FROM public.settlement_cancellations WHERE operation_id = (SELECT id FROM _rm_full_op)) <> 4
     OR (SELECT COUNT(*) FROM public.settlement_cancellations
         WHERE operation_id = (SELECT id FROM _rm_full_op) AND is_reversal) <> 2
     OR (SELECT COUNT(*) FROM public.settlement_scope_transfers) <> 0 THEN
    RAISE EXCEPTION 'post-reversal state is incorrect';
  END IF;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::TEXT, 'role', 'authenticated')::TEXT, true) FROM _rm_ids;
DO $$
DECLARE f _rm_ids%ROWTYPE; rel JSONB; pair RECORD; op RECORD; detail JSONB;
BEGIN
  SELECT * INTO f FROM _rm_ids;
  SELECT home.relationship INTO rel FROM public.get_friend_home_relationships() home WHERE home.id = f.friend;
  IF (rel->>'directBalance')::NUMERIC <> -21
     OR (SELECT (item->>'amount')::NUMERIC FROM jsonb_array_elements(rel->'groupBalances') item
         WHERE item->>'groupId' = f.group_one::TEXT) <> 20
     OR (SELECT (item->>'amount')::NUMERIC FROM jsonb_array_elements(rel->'groupBalances') item
         WHERE item->>'groupId' = f.group_two::TEXT) <> -4
     OR (rel->'totalsByCurrency'->0->>'amount')::NUMERIC <> -5 THEN
    RAISE EXCEPTION 'home relationship after reversal is incorrect: %', rel;
  END IF;
  IF (SELECT s.your_balance FROM public.get_groups_home_summaries() s WHERE s.id = f.group_one) <> 40
     OR (SELECT s.your_balance FROM public.get_groups_home_summaries() s WHERE s.id = f.group_two) <> -4 THEN
    RAISE EXCEPTION 'groups home summaries after reversal are incorrect';
  END IF;
  SELECT * INTO pair FROM public.get_group_pair_totals(f.group_one) t
  WHERE t.user_a = f.actor AND t.user_b = f.friend;
  IF pair.group_amount <> 20 OR pair.direct_amount <> -21 OR pair.amount <> 1 THEN
    RAISE EXCEPTION 'group pair totals after reversal are incorrect: %', pair;
  END IF;
  SELECT * INTO STRICT op FROM public.get_group_settlement_operations(f.group_one) o
  WHERE o.operation_id = (SELECT id FROM _rm_full_op);
  IF op.status <> 'reversed' OR op.local_payment_amount <> 0 THEN
    RAISE EXCEPTION 'group operation after reversal is incorrect: %', op;
  END IF;
  SELECT * INTO STRICT op FROM public.get_friend_settlement_operations(f.friend) o
  WHERE o.operation_id = (SELECT id FROM _rm_full_op);
  IF op.status <> 'reversed' OR op.requested_payment_amount <> 5 OR op.original_from_user_id <> f.actor THEN
    RAISE EXCEPTION 'friend operation after reversal is incorrect: %', op;
  END IF;
  detail := public.get_friend_detail_read_model(f.friend);
  IF (detail->'friend'->>'balance')::NUMERIC <> -21 OR jsonb_array_length(detail->'settlements') <> 4 THEN
    RAISE EXCEPTION 'friend detail after reversal is incorrect: %', detail;
  END IF;
  -- Stubs still empty after all activity.
  IF EXISTS (SELECT 1 FROM public.get_friend_scope_transfers(f.friend))
     OR EXISTS (SELECT 1 FROM public.get_group_scope_transfers(f.group_one)) THEN
    RAISE EXCEPTION 'scope-transfer stubs returned rows after activity';
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
