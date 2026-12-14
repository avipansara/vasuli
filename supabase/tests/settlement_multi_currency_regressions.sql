-- GBP and INR settle like USD, and each currency settles on its own.
-- One pair owes in three currencies: settling GBP (direct + group) leaves INR
-- and USD untouched, INR settles from the other side, reversing the GBP
-- operation restores only GBP, and a currency outside the list is rejected.
-- Run with `npm run test:db`. Every fixture is rolled back at the end.
BEGIN;

CREATE TEMP TABLE _mc_ids (actor UUID, friend UUID, grp UUID) ON COMMIT DROP;
INSERT INTO _mc_ids VALUES (
  '95000000-0000-0000-0000-000000000001',
  '95000000-0000-0000-0000-000000000002',
  '96000000-0000-0000-0000-000000000001'
);

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous)
SELECT actor, 'authenticated', 'authenticated', 'mc-actor@example.invalid', NOW(), NOW(), false, false FROM _mc_ids
UNION ALL SELECT friend, 'authenticated', 'authenticated', 'mc-friend@example.invalid', NOW(), NOW(), false, false FROM _mc_ids;
INSERT INTO public.users (id, name, email, auth_user_id, created_at)
SELECT actor, 'MC actor', 'mc-actor@example.invalid', actor, NOW() FROM _mc_ids
UNION ALL SELECT friend, 'MC friend', 'mc-friend@example.invalid', friend, NOW() FROM _mc_ids;
INSERT INTO public.friendships (user_id, friend_id, status) SELECT actor, friend, 'accepted' FROM _mc_ids;
INSERT INTO public.groups (id, name) SELECT grp, 'MC group' FROM _mc_ids;
INSERT INTO public.group_members (group_id, user_id, role)
SELECT grp, actor, 'admin' FROM _mc_ids UNION ALL SELECT grp, friend, 'member' FROM _mc_ids;

-- From the actor's view: GBP direct -20, GBP group -5, INR direct +500, USD direct -8.
DO $$ DECLARE f _mc_ids%ROWTYPE; e UUID;
BEGIN
  SELECT * INTO f FROM _mc_ids;
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL, 'MC gbp direct', 20, 'GBP', f.friend, f.friend, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 20, 'exact'), (e, f.friend, 0, 'exact');
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (f.grp, 'MC gbp group', 10, 'GBP', f.friend, f.friend, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 5, 'exact'), (e, f.friend, 5, 'exact');
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL, 'MC inr direct', 1000, 'INR', f.actor, f.actor, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 500, 'exact'), (e, f.friend, 500, 'exact');
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL, 'MC usd direct', 8, 'USD', f.friend, f.friend, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 8, 'exact'), (e, f.friend, 0, 'exact');
END $$;

CREATE TEMP TABLE _mc_state (gbp_operation UUID) ON COMMIT DROP;
INSERT INTO _mc_state VALUES (NULL);
GRANT SELECT ON _mc_ids TO authenticated;
GRANT SELECT, UPDATE ON _mc_state TO authenticated;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::TEXT, 'role', 'authenticated')::TEXT, true) FROM _mc_ids;
DO $$
DECLARE f _mc_ids%ROWTYPE; r JSONB;
BEGIN
  SELECT * INTO f FROM _mc_ids;

  BEGIN
    PERFORM public.commit_settlement_operation(
      '97000000-0000-0000-0000-000000000001', f.friend, NULL, 'all_balances', 8, 'EUR', NOW(), -8,
      jsonb_build_array(jsonb_build_object('groupId', NULL, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 8, 'currency', 'EUR')), '[]');
    RAISE EXCEPTION 'EUR settlement was accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'SETTLEMENT_CURRENCY_UNSUPPORTED' THEN RAISE; END IF; END;

  BEGIN
    -- The GBP plan is checked against the GBP balance, not the USD one.
    PERFORM public.commit_settlement_operation(
      '97000000-0000-0000-0000-000000000002', f.friend, NULL, 'all_balances', 8, 'GBP', NOW(), -8,
      jsonb_build_array(jsonb_build_object('groupId', NULL, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 8, 'currency', 'GBP')), '[]');
    RAISE EXCEPTION 'GBP plan with the USD balance was accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'SETTLEMENT_STALE_BALANCE' THEN RAISE; END IF; END;

  BEGIN
    -- Allocations must use the operation's currency.
    PERFORM public.commit_settlement_operation(
      '97000000-0000-0000-0000-000000000003', f.friend, NULL, 'all_balances', 25, 'GBP', NOW(), -25,
      jsonb_build_array(
        jsonb_build_object('groupId', NULL, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 20, 'currency', 'GBP'),
        jsonb_build_object('groupId', f.grp, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 5, 'currency', 'USD')), '[]');
    RAISE EXCEPTION 'mixed-currency allocations were accepted';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM <> 'SETTLEMENT_ALLOCATION_INVALID' THEN RAISE; END IF; END;

  r := public.commit_settlement_operation(
    '97000000-0000-0000-0000-000000000004', f.friend, NULL, 'all_balances', 25, 'GBP', NOW(), -25,
    jsonb_build_array(
      jsonb_build_object('groupId', NULL, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 20, 'currency', 'GBP'),
      jsonb_build_object('groupId', f.grp, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 5, 'currency', 'GBP')), '[]');
  IF (r->>'reused')::BOOLEAN OR (r->>'totalAmount')::NUMERIC <> 25 OR r->>'currency' <> 'GBP'
     OR jsonb_array_length(r->'settlements') <> 2
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(r->'settlements') s WHERE s->>'currency' <> 'GBP') THEN
    RAISE EXCEPTION 'GBP receipt is invalid: %', r;
  END IF;
  UPDATE _mc_state SET gbp_operation = (r->>'operationId')::UUID;

  -- Retrying the same intent returns the stored receipt.
  r := public.commit_settlement_operation(
    '97000000-0000-0000-0000-000000000004', f.friend, NULL, 'all_balances', 25, 'GBP', NOW(), -25,
    jsonb_build_array(
      jsonb_build_object('groupId', NULL, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 20, 'currency', 'GBP'),
      jsonb_build_object('groupId', f.grp, 'fromUserId', f.actor, 'toUserId', f.friend, 'amount', 5, 'currency', 'GBP')), '[]');
  IF NOT (r->>'reused')::BOOLEAN THEN RAISE EXCEPTION 'GBP retry was not reused: %', r; END IF;
END $$;
RESET ROLE;

DO $$ DECLARE f _mc_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _mc_ids;
  IF (SELECT gbp_operation FROM _mc_state) IS NULL THEN RAISE EXCEPTION 'GBP receipt had no operationId'; END IF;
  IF private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'GBP') <> 0
     OR private.settlement_pair_scope_balance(f.actor, f.friend, f.grp, 'GBP') <> 0 THEN
    RAISE EXCEPTION 'GBP did not settle';
  END IF;
  IF private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'INR') <> 500
     OR private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'USD') <> -8 THEN
    RAISE EXCEPTION 'settling GBP changed another currency';
  END IF;
END $$;

-- The friend settles INR from their side.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', friend::TEXT, 'role', 'authenticated')::TEXT, true) FROM _mc_ids;
DO $$
DECLARE f _mc_ids%ROWTYPE; r JSONB;
BEGIN
  SELECT * INTO f FROM _mc_ids;
  r := public.commit_settlement_operation(
    '97000000-0000-0000-0000-000000000005', f.actor, NULL, 'all_balances', 500, 'INR', NOW(), -500,
    jsonb_build_array(jsonb_build_object('groupId', NULL, 'fromUserId', f.friend, 'toUserId', f.actor, 'amount', 500, 'currency', 'INR')), '[]');
  IF (r->>'totalAmount')::NUMERIC <> 500 OR r->>'currency' <> 'INR' THEN
    RAISE EXCEPTION 'INR receipt is invalid: %', r;
  END IF;
END $$;
RESET ROLE;

DO $$ DECLARE f _mc_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _mc_ids;
  IF private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'INR') <> 0
     OR private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'USD') <> -8 THEN
    RAISE EXCEPTION 'INR did not settle on its own';
  END IF;
END $$;

-- Reversing the GBP operation restores only GBP.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::TEXT, 'role', 'authenticated')::TEXT, true) FROM _mc_ids;
DO $$ BEGIN PERFORM public.reverse_settlement_operation((SELECT gbp_operation FROM _mc_state), 0); END $$;
RESET ROLE;

DO $$ DECLARE f _mc_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _mc_ids;
  IF private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'GBP') <> -20
     OR private.settlement_pair_scope_balance(f.actor, f.friend, f.grp, 'GBP') <> -5 THEN
    RAISE EXCEPTION 'GBP reversal did not restore the balances';
  END IF;
  IF private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'INR') <> 0
     OR private.settlement_pair_scope_balance(f.actor, f.friend, NULL, 'USD') <> -8 THEN
    RAISE EXCEPTION 'GBP reversal changed another currency';
  END IF;
END $$;

-- The friend list reads every currency: direct debts in GBP and USD both count
-- (they used to be dropped when the direct balance spanned two currencies),
-- and each direct currency is returned on its own.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::TEXT, 'role', 'authenticated')::TEXT, true) FROM _mc_ids;
DO $$
DECLARE f _mc_ids%ROWTYPE; rel JSONB; totals JSONB; directs JSONB;
BEGIN
  SELECT * INTO f FROM _mc_ids;
  SELECT h.relationship INTO rel FROM public.get_friend_home_relationships() h WHERE h.id = f.friend;
  IF rel IS NULL THEN RAISE EXCEPTION 'friend relationship row is missing'; END IF;
  SELECT jsonb_object_agg(t->>'currency', (t->>'amount')::numeric) INTO totals
  FROM jsonb_array_elements(rel->'totalsByCurrency') t;
  SELECT jsonb_object_agg(d->>'currency', (d->>'amount')::numeric) INTO directs
  FROM jsonb_array_elements(rel->'directBalances') d;
  IF (totals->>'GBP')::numeric IS DISTINCT FROM -25 OR (totals->>'USD')::numeric IS DISTINCT FROM -8
     OR COALESCE((totals->>'INR')::numeric, 0) <> 0 THEN
    RAISE EXCEPTION 'totalsByCurrency is wrong: %', rel->'totalsByCurrency';
  END IF;
  IF directs <> '{"GBP": -20, "USD": -8}'::jsonb THEN
    RAISE EXCEPTION 'directBalances is wrong: %', rel->'directBalances';
  END IF;
  -- Older apps read these two fields; a mixed-currency direct balance still has none.
  IF (rel->>'directBalance')::numeric <> 0 OR rel->'directCurrency' <> 'null'::jsonb THEN
    RAISE EXCEPTION 'legacy direct fields changed: %', rel;
  END IF;
END $$;
RESET ROLE;

ROLLBACK;
