-- Settlement reversal direction regressions.
-- Reversal as actor or friend, stale and unauthorized rejection.
-- Run with `npm run test:db`. Every fixture is rolled back at the end.
BEGIN;

CREATE TEMP TABLE _t06_ids (
  actor uuid, friend_direct uuid,
  friend_group uuid, friend_either uuid, friend_stale uuid, outsider uuid,
  group_normal uuid
) ON COMMIT DROP;
INSERT INTO _t06_ids VALUES (
  '91000000-0000-0000-0000-000000000001',
  '91000000-0000-0000-0000-000000000003',
  '91000000-0000-0000-0000-000000000005',
  '91000000-0000-0000-0000-000000000006',
  '91000000-0000-0000-0000-000000000007',
  '91000000-0000-0000-0000-000000000008',
  '92000000-0000-0000-0000-000000000003'
);

-- Synthetic auth + app users (actor == auth id, mirrors existing SQL tests).
INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous)
SELECT actor,'authenticated','authenticated','t06-actor@example.invalid','2026-01-01'::timestamptz,'2026-01-01'::timestamptz,false,false FROM _t06_ids
UNION ALL SELECT friend_direct,'authenticated','authenticated','t06-direct@example.invalid','2026-01-01'::timestamptz,'2026-01-01'::timestamptz,false,false FROM _t06_ids
UNION ALL SELECT friend_group,'authenticated','authenticated','t06-group@example.invalid','2026-01-01'::timestamptz,'2026-01-01'::timestamptz,false,false FROM _t06_ids
UNION ALL SELECT friend_either,'authenticated','authenticated','t06-either@example.invalid','2026-01-01'::timestamptz,'2026-01-01'::timestamptz,false,false FROM _t06_ids
UNION ALL SELECT friend_stale,'authenticated','authenticated','t06-stale@example.invalid','2026-01-01'::timestamptz,'2026-01-01'::timestamptz,false,false FROM _t06_ids
UNION ALL SELECT outsider,'authenticated','authenticated','t06-outsider@example.invalid','2026-01-01'::timestamptz,'2026-01-01'::timestamptz,false,false FROM _t06_ids;

INSERT INTO public.users (id, name, auth_user_id, created_at)
SELECT actor,'T06 actor',actor,'2026-01-01'::timestamptz FROM _t06_ids
UNION ALL SELECT friend_direct,'T06 direct',friend_direct,'2026-01-01'::timestamptz FROM _t06_ids
UNION ALL SELECT friend_group,'T06 group',friend_group,'2026-01-01'::timestamptz FROM _t06_ids
UNION ALL SELECT friend_either,'T06 either',friend_either,'2026-01-01'::timestamptz FROM _t06_ids
UNION ALL SELECT friend_stale,'T06 stale',friend_stale,'2026-01-01'::timestamptz FROM _t06_ids
UNION ALL SELECT outsider,'T06 outsider',outsider,'2026-01-01'::timestamptz FROM _t06_ids;

INSERT INTO public.friendships (user_id, friend_id, status)
SELECT actor, friend_direct, 'accepted' FROM _t06_ids
UNION ALL SELECT actor, friend_group, 'accepted' FROM _t06_ids
UNION ALL SELECT actor, friend_either, 'accepted' FROM _t06_ids
UNION ALL SELECT actor, friend_stale, 'accepted' FROM _t06_ids;

INSERT INTO public.groups (id, name) SELECT group_normal, 'T06 normal' FROM _t06_ids;

INSERT INTO public.group_members (group_id, user_id, role)
SELECT group_normal, actor, 'admin' FROM _t06_ids
UNION ALL SELECT group_normal, friend_group, 'member' FROM _t06_ids;

-- Balances (actor perspective):
-- direct pair: direct -20 (actor owes friend)
-- group pair: group -20, direct 0
-- either pair: direct -20
-- stale pair: direct -20
DO $$
DECLARE f _t06_ids%ROWTYPE; e uuid;
BEGIN
  SELECT * INTO f FROM _t06_ids;
  -- direct -20: paid by friend_direct, actor split 20
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL, 't06 direct', 20, 'USD', f.friend_direct, f.friend_direct, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 20, 'exact'), (e, f.friend_direct, 0, 'exact');

  -- normal group -20: paid by friend_group, actor split 20
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (f.group_normal, 't06 group', 40, 'USD', f.friend_group, f.friend_group, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 20, 'exact'), (e, f.friend_group, 20, 'exact');

  -- either direct -20
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL, 't06 either', 20, 'USD', f.friend_either, f.friend_either, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 20, 'exact'), (e, f.friend_either, 0, 'exact');

  -- stale direct -20
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL, 't06 stale', 20, 'USD', f.friend_stale, f.friend_stale, NOW()) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e, f.actor, 20, 'exact'), (e, f.friend_stale, 0, 'exact');
END $$;

GRANT SELECT ON _t06_ids TO authenticated;
SET LOCAL ROLE authenticated;

-- 4) Normal direct partial (actor pays 5 of -20 => post -15), reverse as actor.
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::text, 'role', 'authenticated')::text, true) FROM _t06_ids;
DO $$
DECLARE
  f _t06_ids%ROWTYPE; receipt jsonb; allocs jsonb; op uuid; r jsonb;
BEGIN
  SELECT * INTO f FROM _t06_ids;
  allocs := jsonb_build_array(jsonb_build_object(
    'groupId', NULL, 'fromUserId', f.actor::text, 'toUserId', f.friend_direct::text,
    'amount', 5, 'currency', 'USD'));
  receipt := public.commit_settlement_operation(
    '93000000-0000-0000-0000-000000000002'::uuid, f.friend_direct, NULL, 'all_balances',
    5, 'USD', NOW(), -20, allocs, '[]'::jsonb);
  op := (receipt->>'operationId')::uuid;
  r := public.reverse_settlement_operation(op, -15);
  IF r->>'status' <> 'reversed' THEN RAISE EXCEPTION 'direct reverse failed: %', r; END IF;
END $$;

-- 5) Normal group payment (group -20, actor pays 20 => post 0).
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::text, 'role', 'authenticated')::text, true) FROM _t06_ids;
DO $$
DECLARE
  f _t06_ids%ROWTYPE; receipt jsonb; allocs jsonb; op uuid; r jsonb;
BEGIN
  SELECT * INTO f FROM _t06_ids;
  allocs := jsonb_build_array(jsonb_build_object(
    'groupId', f.group_normal::text, 'fromUserId', f.actor::text, 'toUserId', f.friend_group::text,
    'amount', 20, 'currency', 'USD'));
  receipt := public.commit_settlement_operation(
    '93000000-0000-0000-0000-000000000004'::uuid, f.friend_group, f.group_normal, 'group',
    20, 'USD', NOW(), -20, allocs, '[]'::jsonb);
  op := (receipt->>'operationId')::uuid;
  r := public.reverse_settlement_operation(op, 0);
  IF r->>'status' <> 'reversed' THEN RAISE EXCEPTION 'normal group reverse failed: %', r; END IF;
END $$;

-- 7) Either participant: two identical direct ops, one reversed by actor (-15), one by friend (+15).
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::text, 'role', 'authenticated')::text, true) FROM _t06_ids;
DO $$
DECLARE
  f _t06_ids%ROWTYPE; allocs jsonb; r1 jsonb; op1 uuid;
BEGIN
  SELECT * INTO f FROM _t06_ids;
  allocs := jsonb_build_array(jsonb_build_object(
    'groupId', NULL, 'fromUserId', f.actor::text, 'toUserId', f.friend_either::text,
    'amount', 5, 'currency', 'USD'));
  op1 := (public.commit_settlement_operation(
    '93000000-0000-0000-0000-000000000005'::uuid, f.friend_either, NULL, 'all_balances',
    5, 'USD', NOW(), -20, allocs, '[]'::jsonb)->>'operationId')::uuid;
  r1 := public.reverse_settlement_operation(op1, -15);
  IF r1->>'status' <> 'reversed' THEN RAISE EXCEPTION 'either-participant actor reverse failed'; END IF;
END $$;
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::text, 'role', 'authenticated')::text, true) FROM _t06_ids;
DO $$
DECLARE f _t06_ids%ROWTYPE; allocs jsonb; op2 uuid;
BEGIN
  SELECT * INTO f FROM _t06_ids;
  allocs := jsonb_build_array(jsonb_build_object(
    'groupId', NULL, 'fromUserId', f.actor::text, 'toUserId', f.friend_either::text,
    'amount', 5, 'currency', 'USD'));
  op2 := (public.commit_settlement_operation(
    '93000000-0000-0000-0000-000000000006'::uuid, f.friend_either, NULL, 'all_balances',
    5, 'USD', NOW(), -20, allocs, '[]'::jsonb)->>'operationId')::uuid;
  CREATE TEMP TABLE _t06_either_op2 ON COMMIT DROP AS SELECT op2 AS id;
END $$;
SELECT set_config('request.jwt.claims', json_build_object('sub', friend_either::text, 'role', 'authenticated')::text, true) FROM _t06_ids;
DO $$
DECLARE r jsonb;
BEGIN
  -- Friend's own perspective of post (-15 actor) is +15.
  r := public.reverse_settlement_operation((SELECT id FROM _t06_either_op2), 15);
  IF r->>'status' <> 'reversed' THEN RAISE EXCEPTION 'either-participant friend reverse failed: %', r; END IF;
END $$;

-- 8) Stale and unauthorized reversals are rejected.
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::text, 'role', 'authenticated')::text, true) FROM _t06_ids;
DO $$
DECLARE f _t06_ids%ROWTYPE; allocs jsonb; op uuid;
BEGIN
  SELECT * INTO f FROM _t06_ids;
  allocs := jsonb_build_array(jsonb_build_object(
    'groupId', NULL, 'fromUserId', f.actor::text, 'toUserId', f.friend_stale::text,
    'amount', 5, 'currency', 'USD'));
  op := (public.commit_settlement_operation(
    '93000000-0000-0000-0000-000000000007'::uuid, f.friend_stale, NULL, 'all_balances',
    5, 'USD', NOW(), -20, allocs, '[]'::jsonb)->>'operationId')::uuid;
  CREATE TEMP TABLE _t06_stale_op ON COMMIT DROP AS SELECT op AS id;
END $$;
DO $$
DECLARE op uuid;
BEGIN
  SELECT id INTO op FROM _t06_stale_op;
  BEGIN
    PERFORM public.reverse_settlement_operation(op, -14);
    RAISE EXCEPTION 'stale reverse should have been rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%SETTLEMENT_STALE_BALANCE%' THEN RAISE EXCEPTION 'stale reverse wrong error: %', SQLERRM; END IF;
  END;
END $$;
SELECT set_config('request.jwt.claims', json_build_object('sub', outsider::text, 'role', 'authenticated')::text, true) FROM _t06_ids;
DO $$
BEGIN
  BEGIN
    PERFORM public.reverse_settlement_operation((SELECT id FROM _t06_stale_op), -15);
    RAISE EXCEPTION 'unauthorized reverse should have been rejected';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%SETTLEMENT_REVERSAL_UNAUTHORIZED%' THEN RAISE EXCEPTION 'unauthorized reverse wrong error: %', SQLERRM; END IF;
  END;
END $$;

-- Correct actor reverse still succeeds after rejected attempts (guards not weakened).
SELECT set_config('request.jwt.claims', json_build_object('sub', actor::text, 'role', 'authenticated')::text, true) FROM _t06_ids;
DO $$
DECLARE r jsonb;
BEGIN
  r := public.reverse_settlement_operation((SELECT id FROM _t06_stale_op), -15);
  IF r->>'status' <> 'reversed' THEN RAISE EXCEPTION 'post-rejection actor reverse failed'; END IF;
END $$;

ROLLBACK;
