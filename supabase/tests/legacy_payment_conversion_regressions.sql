-- Legacy payment conversion (migration 20261209130000).
--
-- Every public.settlements row without an operation is converted into its own
-- settlement operation. The migration already ran against this database, so
-- the test inserts operation-less rows and calls the conversion function
-- (`private.convert_legacy_payments_to_operations`) itself.
--
-- Asserts: one committed operation per payment with the documented values,
-- balances (get_group_pair_totals / get_friend_home_relationships) identical
-- before and after, the operation read RPCs list converted payments, no push
-- event or outbox row is created, re-running is a no-op, and converted direct
-- and group payments are deleted through reverse_settlement_operation (newest
-- first, by either participant) restoring the pre-payment balances.
--
-- Fixture (USD, A-oriented = positive when the friend owes A):
--   A-B: direct B paid 100 (A owes 50), g1 A paid 60 (B owes 20),
--        g2 B paid 30 (A owes 15)  -> expenses only: -45
--   A-C: direct A paid 40 (C owes 20), g1 (C owes 20) -> +40
--   B-C: direct C paid 20 (B owes 10) -> B-oriented -10
-- Legacy payments, in creation order:
--   p1 A->B 30 direct   p2 B->A 10 direct   p3 C->A 15 direct
--   p4 B->A 8 g1        p5 A->C 5 g1        p6 A->B 6 g2     p7 B->C 4 direct
--
-- Run against LOCAL Supabase only, isolated transaction, rolls back.
BEGIN;

CREATE FUNCTION pg_temp.act_as(auth_id uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);
END;
$$;

CREATE FUNCTION pg_temp.expect_error(stmt text, expected_message text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'Expected % but statement succeeded: %', expected_message, stmt;
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> expected_message THEN
    RAISE EXCEPTION 'Expected %, got %: %', expected_message, SQLERRM, stmt;
  END IF;
END;
$$;

-- Everything a balance reader shows a user: Home relationships and group pair
-- totals for the groups used below, as stable JSON.
CREATE FUNCTION pg_temp.balance_snapshot(viewer uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE result jsonb;
BEGIN
  PERFORM pg_temp.act_as(viewer);
  SELECT jsonb_build_object(
    'home', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'balance', r.balance,
        'relationship', r.relationship) ORDER BY r.id)
      FROM public.get_friend_home_relationships() r), '[]'::jsonb),
    'g1', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.user_a, t.user_b, t.currency)
      FROM public.get_group_pair_totals('c9100000-0000-0000-0000-000000000001') t), '[]'::jsonb),
    'g2', COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.user_a, t.user_b, t.currency)
      FROM public.get_group_pair_totals('c9100000-0000-0000-0000-000000000002') t), '[]'::jsonb))
  INTO result;
  RETURN result;
END;
$$;

-- The viewer's total with a friend, the same number Friend detail passes to
-- Delete as the expected balance.
CREATE FUNCTION pg_temp.total_with(viewer uuid, friend uuid) RETURNS numeric LANGUAGE plpgsql AS $$
DECLARE result numeric;
BEGIN
  PERFORM pg_temp.act_as(viewer);
  SELECT (elem->>'amount')::numeric INTO result
  FROM public.get_friend_home_relationships() r,
    jsonb_array_elements(r.relationship->'totalsByCurrency') elem
  WHERE r.id = friend AND elem->>'currency' = 'USD';
  RETURN COALESCE(result, 0);
END;
$$;

CREATE FUNCTION pg_temp.op_of(p_note text) RETURNS uuid LANGUAGE sql AS $$
  SELECT operation_id FROM public.settlements WHERE notes = p_note;
$$;

-- Reverse as the authenticated user, like the app does.
CREATE FUNCTION pg_temp.delete_as(viewer uuid, p_note text, expected numeric) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE result jsonb;
BEGIN
  PERFORM pg_temp.act_as(viewer);
  SET LOCAL ROLE authenticated;
  result := public.reverse_settlement_operation(pg_temp.op_of(p_note), expected);
  RESET ROLE;
  RETURN result;
END;
$$;

CREATE TEMP TABLE test_state (key text PRIMARY KEY, val jsonb);
GRANT ALL ON test_state TO PUBLIC;

DO $$
DECLARE
  a constant uuid := 'c9000000-0000-0000-0000-000000000001';
  b constant uuid := 'c9000000-0000-0000-0000-000000000002';
  c constant uuid := 'c9000000-0000-0000-0000-000000000003';
  g1 constant uuid := 'c9100000-0000-0000-0000-000000000001';
  g2 constant uuid := 'c9100000-0000-0000-0000-000000000002';
  base constant timestamptz := '2026-03-01 12:00:00+00';
  e uuid;
BEGIN
  INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous) VALUES
    (a,'authenticated','authenticated','lpc-a@example.invalid',now(),now(),false,false),
    (b,'authenticated','authenticated','lpc-b@example.invalid',now(),now(),false,false),
    (c,'authenticated','authenticated','lpc-c@example.invalid',now(),now(),false,false);
  INSERT INTO public.users (id, name, auth_user_id) VALUES
    (a,'LPC A',a),(b,'LPC B',b),(c,'LPC C',c);
  INSERT INTO public.friendships (user_id, friend_id, status) VALUES
    (a,b,'accepted'),(a,c,'accepted'),(b,c,'accepted');
  INSERT INTO public.groups (id, name) VALUES (g1,'lpc g1'),(g2,'lpc g2');
  INSERT INTO public.group_members (group_id, user_id, role) VALUES
    (g1,a,'admin'),(g1,b,'member'),(g1,c,'member'),
    (g2,a,'admin'),(g2,b,'member');

  -- A-B direct: B paid 100, split 50/50 -> A owes B 50.
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL,'ab direct',100,'USD',b,b,base) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e,a,50,'exact'),(e,b,50,'exact');
  -- A-C direct: A paid 40, split 20/20 -> C owes A 20.
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL,'ac direct',40,'USD',a,a,base) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e,a,20,'exact'),(e,c,20,'exact');
  -- B-C direct: C paid 20, split 10/10 -> B owes C 10.
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (NULL,'bc direct',20,'USD',c,c,base) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e,b,10,'exact'),(e,c,10,'exact');
  -- g1: A paid 60 split three ways -> B and C each owe A 20.
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (g1,'g1 dinner',60,'USD',a,a,base) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e,a,20,'exact'),(e,b,20,'exact'),(e,c,20,'exact');
  -- g2: B paid 30 split 15/15 -> A owes B 15.
  INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
  VALUES (g2,'g2 lunch',30,'USD',b,b,base) RETURNING id INTO e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (e,a,15,'exact'),(e,b,15,'exact');

  -- Legacy payments: no operation_id, distinct created_at, no commitment.
  INSERT INTO public.settlements (group_id, from_user_id, to_user_id, amount, currency, date, notes, created_at) VALUES
    (NULL,a,b,30,'USD',base + interval '1 day','p1',base + interval '1 day'),
    (NULL,b,a,10,'USD',base + interval '2 day','p2',base + interval '2 day'),
    (NULL,c,a,15,'USD',base + interval '3 day','p3',base + interval '3 day'),
    (g1,  b,a, 8,'USD',base + interval '4 day','p4',base + interval '4 day'),
    (g1,  a,c, 5,'USD',base + interval '5 day','p5',base + interval '5 day'),
    (g2,  a,b, 6,'USD',base + interval '6 day','p6',base + interval '6 day'),
    (NULL,b,c, 4,'USD',base + interval '7 day','p7',base + interval '7 day');

  IF (SELECT count(*) FROM public.settlements WHERE operation_id IS NULL AND notes LIKE 'p_') <> 7 THEN
    RAISE EXCEPTION 'Fixture should hold 7 legacy payments';
  END IF;

  -- Pre-conversion balances as every participant sees them.
  INSERT INTO test_state VALUES
    ('snap_a', pg_temp.balance_snapshot(a)),
    ('snap_b', pg_temp.balance_snapshot(b)),
    ('snap_c', pg_temp.balance_snapshot(c));
  IF pg_temp.total_with(a, b) <> -27 OR pg_temp.total_with(a, c) <> 30
     OR pg_temp.total_with(b, c) <> -6 THEN
    RAISE EXCEPTION 'Unexpected fixture balances: AB %, AC %, BC %',
      pg_temp.total_with(a, b), pg_temp.total_with(a, c), pg_temp.total_with(b, c);
  END IF;
END;
$$;

DO $$
DECLARE
  a constant uuid := 'c9000000-0000-0000-0000-000000000001';
  b constant uuid := 'c9000000-0000-0000-0000-000000000002';
  c constant uuid := 'c9000000-0000-0000-0000-000000000003';
  g1 constant uuid := 'c9100000-0000-0000-0000-000000000001';
  g2 constant uuid := 'c9100000-0000-0000-0000-000000000002';
  events_before bigint; outbox_before bigint; ops_before bigint;
  activities_before bigint; converted integer;
  rec RECORD;
  ops jsonb;
BEGIN
  -- Make the push trigger live so a leak would be visible, and prove the
  -- trigger really fires for a normal positive-amount operation (rolled back).
  UPDATE private.push_notification_rollout SET enabled = true;
  events_before := (SELECT count(*) FROM public.push_notification_events);
  BEGIN
    INSERT INTO public.settlement_operations (actor_user_id, friend_user_id, mode, currency,
      expected_balance, requested_payment_amount, payment_intent_id)
    VALUES (a, b, 'all_balances', 'USD', 0, 1, gen_random_uuid());
    IF (SELECT count(*) FROM public.push_notification_events) = events_before THEN
      RAISE EXCEPTION 'SANITY: the settlement push trigger did not fire';
    END IF;
    RAISE EXCEPTION 'SANITY_ROLLBACK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'SANITY_ROLLBACK' THEN RAISE; END IF;
  END;

  events_before := (SELECT count(*) FROM public.push_notification_events);
  outbox_before := (SELECT count(*) FROM public.push_notification_outbox);
  activities_before := (SELECT count(*) FROM public.activities);
  ops_before := (SELECT count(*) FROM public.settlement_operations);

  converted := private.convert_legacy_payments_to_operations();
  IF converted <> 7 THEN RAISE EXCEPTION 'Expected 7 conversions, got %', converted; END IF;

  -- Exactly one new committed operation per payment, no leftovers.
  IF (SELECT count(*) FROM public.settlement_operations) <> ops_before + 7 THEN
    RAISE EXCEPTION 'Conversion did not create exactly 7 operations';
  END IF;
  IF EXISTS (SELECT 1 FROM public.settlements WHERE operation_id IS NULL) THEN
    RAISE EXCEPTION 'A legacy payment kept a NULL operation_id';
  END IF;
  IF (SELECT count(DISTINCT operation_id) FROM public.settlements WHERE notes LIKE 'p_') <> 7 THEN
    RAISE EXCEPTION 'Payments must not share an operation';
  END IF;

  -- Documented column values, including the reconstructed expected_balance.
  FOR rec IN
    SELECT * FROM (VALUES
      ('p1', a, b, NULL::uuid, 'all_balances', 30::numeric, -45::numeric),
      ('p2', b, a, NULL, 'all_balances', 10, 15),
      ('p3', c, a, NULL, 'all_balances', 15, -40),
      ('p4', b, a, g1,   'group',        8, 25),
      ('p5', a, c, g1,   'group',        5, 25),
      ('p6', a, b, g2,   'group',        6, -33),
      ('p7', b, c, NULL, 'all_balances', 4, -10)
    ) v(note, actor, friend, grp, mode, amount, expected)
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM public.settlements s
      JOIN public.settlement_operations o ON o.id = s.operation_id
      WHERE s.notes = rec.note
        AND o.actor_user_id = rec.actor AND s.from_user_id = rec.actor
        AND o.friend_user_id = rec.friend AND s.to_user_id = rec.friend
        AND o.group_id IS NOT DISTINCT FROM rec.grp
        AND o.mode = rec.mode
        AND o.currency = 'USD'
        AND o.status = 'committed' AND o.reversed_at IS NULL
        AND o.requested_payment_amount = rec.amount AND s.amount = rec.amount
        AND o.created_at = s.created_at
        AND o.expected_balance = rec.expected
        AND o.request_fingerprint IS NULL
        AND o.payment_intent_id IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Converted operation for % does not match the documented values', rec.note;
    END IF;
  END LOOP;
  IF (SELECT count(DISTINCT o.payment_intent_id) FROM public.settlement_operations o
      JOIN public.settlements s ON s.operation_id = o.id WHERE s.notes LIKE 'p_') <> 7 THEN
    RAISE EXCEPTION 'payment_intent_id must be fresh per operation';
  END IF;

  -- No side effects: no push events/outbox, no activities, no new settlement
  -- or cancellation rows.
  IF (SELECT count(*) FROM public.push_notification_events) <> events_before
     OR (SELECT count(*) FROM public.push_notification_outbox) <> outbox_before THEN
    RAISE EXCEPTION 'Conversion queued push notifications';
  END IF;
  IF (SELECT count(*) FROM public.activities) <> activities_before THEN
    RAISE EXCEPTION 'Conversion created activity rows';
  END IF;
  IF (SELECT count(*) FROM public.settlements WHERE notes LIKE 'p_') <> 7
     OR EXISTS (SELECT 1 FROM public.settlement_cancellations) THEN
    RAISE EXCEPTION 'Conversion changed settlement or cancellation rows';
  END IF;

  -- Balances are identical for every participant.
  IF pg_temp.balance_snapshot(a) IS DISTINCT FROM (SELECT val FROM test_state WHERE key = 'snap_a')
     OR pg_temp.balance_snapshot(b) IS DISTINCT FROM (SELECT val FROM test_state WHERE key = 'snap_b')
     OR pg_temp.balance_snapshot(c) IS DISTINCT FROM (SELECT val FROM test_state WHERE key = 'snap_c') THEN
    RAISE EXCEPTION 'Balances changed across the conversion';
  END IF;

  -- Operation read RPCs list converted payments like native ones.
  PERFORM pg_temp.act_as(a);
  SELECT jsonb_agg(jsonb_build_object('amount', requested_payment_amount, 'from', original_from_user_id,
      'to', original_to_user_id, 'date', original_date, 'status', status,
      'cancellations', cancellations) ORDER BY original_date)
  INTO ops FROM public.get_friend_settlement_operations(b);
  IF jsonb_array_length(ops) <> 4
     OR (SELECT jsonb_agg(x->>'amount' ORDER BY ord) FROM jsonb_array_elements(ops) WITH ORDINALITY t(x, ord))
        <> '["30.00","10.00","8.00","6.00"]'::jsonb
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(ops) x
        WHERE x->>'status' <> 'committed' OR x->'cancellations' <> '[]'::jsonb) THEN
    RAISE EXCEPTION 'get_friend_settlement_operations did not return the converted payments: %', ops;
  END IF;
  IF (ops->0->>'from')::uuid <> a OR (ops->0->>'to')::uuid <> b
     OR (ops->0->>'date')::timestamptz <> '2026-03-02 12:00:00+00' THEN
    RAISE EXCEPTION 'Converted payment lost its original direction or date: %', ops->0;
  END IF;
  IF (SELECT count(*) FROM public.get_group_settlement_operations(g1)) <> 2
     OR (SELECT count(*) FROM public.get_group_settlement_operations(g2)) <> 1
     OR (SELECT local_payment_amount FROM public.get_group_settlement_operations(g2)) <> 6 THEN
    RAISE EXCEPTION 'get_group_settlement_operations did not return the converted group payments';
  END IF;

  -- Re-running is a no-op.
  IF private.convert_legacy_payments_to_operations() <> 0
     OR (SELECT count(*) FROM public.settlement_operations) <> ops_before + 7 THEN
    RAISE EXCEPTION 'Re-running the conversion was not a no-op';
  END IF;
END;
$$;

DO $$
DECLARE
  a constant uuid := 'c9000000-0000-0000-0000-000000000001';
  b constant uuid := 'c9000000-0000-0000-0000-000000000002';
  c constant uuid := 'c9000000-0000-0000-0000-000000000003';
  g2 constant uuid := 'c9100000-0000-0000-0000-000000000002';
  receipt jsonb;
BEGIN
  -- An older payment is stale while newer payments exist (later activity).
  PERFORM pg_temp.expect_error(
    format('SELECT pg_temp.delete_as(%L, ''p1'', -27)', a), 'SETTLEMENT_STALE_BALANCE');

  -- Converted group payment p6 (A->B 6 in g2), deleted by its actor A.
  IF (SELECT group_amount FROM public.get_group_pair_totals(g2) LIMIT 1) NOT IN (-9, 9) THEN
    RAISE EXCEPTION 'g2 should show the 6 payment before delete';
  END IF;
  receipt := pg_temp.delete_as(a, 'p6', -27);
  IF receipt->>'status' <> 'reversed' OR (receipt->>'reused')::boolean THEN
    RAISE EXCEPTION 'p6 delete receipt wrong: %', receipt;
  END IF;
  IF pg_temp.total_with(a, b) <> -33 THEN
    RAISE EXCEPTION 'A-B total after deleting p6 should be -33, got %', pg_temp.total_with(a, b);
  END IF;
  PERFORM pg_temp.act_as(a);
  IF abs((SELECT group_amount FROM public.get_group_pair_totals(g2) LIMIT 1)) <> 15 THEN
    RAISE EXCEPTION 'g2 balance not restored to the pre-payment 15';
  END IF;
  IF (SELECT status FROM public.settlement_operations WHERE id = pg_temp.op_of('p6')) <> 'reversed'
     OR (SELECT count(*) FROM public.settlement_operation_reversals WHERE operation_id = pg_temp.op_of('p6')) <> 1
     OR (SELECT count(*) FROM public.settlements WHERE operation_id = pg_temp.op_of('p6')) <> 2 THEN
    RAISE EXCEPTION 'p6 reversal rows missing';
  END IF;
  -- Deleting again is retry-safe.
  IF NOT (pg_temp.delete_as(a, 'p6', -33)->>'reused')::boolean THEN
    RAISE EXCEPTION 'Repeat delete of p6 should be reused';
  END IF;

  -- Chain: p4 (group g1, B->A 8) deleted by the friend A while actor is B,
  -- then p2 (direct, B->A 10), then p1 (direct, A->B 30).
  receipt := pg_temp.delete_as(a, 'p4', -33);
  IF pg_temp.total_with(a, b) <> -25 THEN
    RAISE EXCEPTION 'A-B total after deleting p4 should be -25, got %', pg_temp.total_with(a, b);
  END IF;
  receipt := pg_temp.delete_as(a, 'p2', -25);
  IF pg_temp.total_with(a, b) <> -15 THEN
    RAISE EXCEPTION 'A-B total after deleting p2 should be -15, got %', pg_temp.total_with(a, b);
  END IF;
  receipt := pg_temp.delete_as(a, 'p1', -15);
  IF pg_temp.total_with(a, b) <> -45 THEN
    RAISE EXCEPTION 'A-B total after deleting p1 should be the pre-payment -45, got %', pg_temp.total_with(a, b);
  END IF;

  -- Direct payment p7 (B->C 4) deleted by its payer B restores B-C to -10.
  IF pg_temp.total_with(b, c) <> -6 THEN RAISE EXCEPTION 'B-C total should be -6 before delete'; END IF;
  receipt := pg_temp.delete_as(b, 'p7', -6);
  IF pg_temp.total_with(b, c) <> -10 THEN
    RAISE EXCEPTION 'B-C total after deleting p7 should be -10, got %', pg_temp.total_with(b, c);
  END IF;

  -- A-C: p3 is older than p5, so it is stale until p5 is gone. p5 (group g1,
  -- A->C 5) is deleted by the receiving friend C (C-oriented total -30).
  PERFORM pg_temp.expect_error(
    format('SELECT pg_temp.delete_as(%L, ''p3'', 30)', a), 'SETTLEMENT_STALE_BALANCE');
  receipt := pg_temp.delete_as(c, 'p5', -30);
  IF pg_temp.total_with(a, c) <> 25 THEN
    RAISE EXCEPTION 'A-C total after deleting p5 should be 25, got %', pg_temp.total_with(a, c);
  END IF;
  receipt := pg_temp.delete_as(a, 'p3', 25);
  IF pg_temp.total_with(a, c) <> 40 THEN
    RAISE EXCEPTION 'A-C total after deleting p3 should be the pre-payment 40, got %', pg_temp.total_with(a, c);
  END IF;

  -- Every pair is back to its expenses-only balance.
  IF pg_temp.total_with(a, b) <> -45 OR pg_temp.total_with(a, c) <> 40
     OR pg_temp.total_with(b, c) <> -10 THEN
    RAISE EXCEPTION 'Not all pairs returned to the pre-payment balances';
  END IF;
END;
$$;

ROLLBACK;
