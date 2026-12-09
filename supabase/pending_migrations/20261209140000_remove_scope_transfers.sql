-- Retire scope transfers (Step 1 of 2).
--
-- Product decision 2026-12-09. ADR-0004 replaced scope transfers with balance
-- cancellations; production has 0 rows in public.settlement_scope_transfers and
-- 0 settlements with backfilled_transfer_id, and nothing can create one. This
-- migration removes every use of them from the balance, settlement and read
-- functions. On transfer-free data each function returns exactly what it did
-- before (verified by a before/after capture of every rewritten read RPC).
--
-- Kept on purpose, ONLY for app versions <= v1.0.31 that are still installed
-- (this compatibility layer, the table, and settlements.backfilled_transfer_id
-- are all removed in Step 2, a later release):
--   * public.get_friend_scope_transfers(uuid) / get_group_scope_transfers(uuid)
--       Stubs that return no rows. Old apps call them inside the friend and
--       group page loads and fail the page if the call errors.
--   * public.commit_settlement_operation(... p_transfers jsonb DEFAULT ...)
--       The parameter stays so callers that pass it by name still resolve. A
--       non-empty array raises SETTLEMENT_TRANSFERS_FROZEN, as before; an
--       empty or omitted one is ignored. The receipt keeps 'transfers': [].
--   * public.commit_zero_net_settlement_operation(...)
--       Raises SETTLEMENT_TRANSFERS_FROZEN after its original validation.
--   * The settlement_scope_transfers table stays in the supabase_realtime
--       publication (older apps subscribe to it; removing it from the
--       publication would make their channel subscription fail). It never
--       emits: anon and authenticated hold no privileges and RLS has no
--       policy, so there is nothing for a client to receive.
--   * The table itself, settlements.backfilled_transfer_id and its foreign key
--       (settlements_backfilled_transfer_id_fkey) stay until Step 2.
--
-- The 20261209120000 and 20261209130000 migrations were edited in place (never
-- applied anywhere) to drop their transfer / backfill terms, so this migration
-- does not redefine private.compute_group_pair_totals,
-- private.legacy_payment_balance_before or
-- private.convert_legacy_payments_to_operations.


-- Per-scope pair balance (actor-oriented): cash plus balance cancellations.
-- The scope-transfer term and its converted-transfer exclusion are gone.
CREATE OR REPLACE FUNCTION private.settlement_pair_scope_balance(p_actor_user_id uuid, p_friend_user_id uuid, p_group_id uuid, p_currency text)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  direct_cash NUMERIC;
  direct_cancellation_effect NUMERIC;
  group_cash NUMERIC;
  group_cancellation_net NUMERIC;
BEGIN
  IF p_group_id IS NULL THEN
    SELECT COALESCE((SELECT SUM(CASE
      WHEN e.paid_by = p_actor_user_id THEN COALESCE(friend_split.amount, 0)
      WHEN e.paid_by = p_friend_user_id THEN -COALESCE(actor_split.amount, 0)
      ELSE 0 END)
      FROM public.expenses e
      LEFT JOIN public.expense_splits actor_split
        ON actor_split.expense_id = e.id AND actor_split.user_id = p_actor_user_id
      LEFT JOIN public.expense_splits friend_split
        ON friend_split.expense_id = e.id AND friend_split.user_id = p_friend_user_id
      WHERE e.deleted_at IS NULL AND e.group_id IS NULL
        AND e.currency = p_currency AND e.paid_by IN (p_actor_user_id, p_friend_user_id)), 0)
    + COALESCE((SELECT SUM(CASE WHEN s.from_user_id = p_actor_user_id
        THEN s.amount ELSE -s.amount END)
      FROM public.settlements s
      WHERE s.group_id IS NULL AND s.currency = p_currency
        AND ((s.from_user_id = p_actor_user_id AND s.to_user_id = p_friend_user_id)
          OR (s.from_user_id = p_friend_user_id AND s.to_user_id = p_actor_user_id))), 0)
    INTO direct_cash;
    -- Cancellations carry the effect captured at commit time. Apply that
    -- immutable effect directly; later expenses must not change its meaning.
    SELECT COALESCE(SUM((CASE WHEN c.is_reversal THEN -1 ELSE 1 END)
      * CASE WHEN o.actor_user_id = p_actor_user_id
        THEN c.signed_group_balance_delta ELSE -c.signed_group_balance_delta END), 0)
    INTO direct_cancellation_effect
    FROM public.settlement_cancellations c
    JOIN public.settlement_operations o ON o.id = c.operation_id
    WHERE c.currency = p_currency
      AND ((o.actor_user_id = p_actor_user_id AND o.friend_user_id = p_friend_user_id)
        OR (o.actor_user_id = p_friend_user_id AND o.friend_user_id = p_actor_user_id));
    RETURN direct_cash - direct_cancellation_effect;
  ELSE
    SELECT COALESCE((SELECT SUM(CASE
      WHEN e.paid_by = p_actor_user_id THEN COALESCE(friend_split.amount, 0)
      WHEN e.paid_by = p_friend_user_id THEN -COALESCE(actor_split.amount, 0)
      ELSE 0 END)
      FROM public.expenses e
      JOIN public.group_members actor_member
        ON actor_member.group_id = e.group_id AND actor_member.user_id = p_actor_user_id
      JOIN public.group_members friend_member
        ON friend_member.group_id = e.group_id AND friend_member.user_id = p_friend_user_id
      LEFT JOIN public.expense_splits actor_split
        ON actor_split.expense_id = e.id AND actor_split.user_id = p_actor_user_id
      LEFT JOIN public.expense_splits friend_split
        ON friend_split.expense_id = e.id AND friend_split.user_id = p_friend_user_id
      WHERE e.deleted_at IS NULL AND e.group_id = p_group_id
        AND e.currency = p_currency AND e.paid_by IN (p_actor_user_id, p_friend_user_id)), 0)
    + COALESCE((SELECT SUM(CASE WHEN s.from_user_id = p_friend_user_id
        THEN -s.amount WHEN s.to_user_id = p_friend_user_id
        THEN s.amount ELSE 0 END)
      FROM public.settlements s
      JOIN public.group_members actor_member
        ON actor_member.group_id = s.group_id AND actor_member.user_id = p_actor_user_id
      JOIN public.group_members friend_member
        ON friend_member.group_id = s.group_id AND friend_member.user_id = p_friend_user_id
      WHERE s.group_id = p_group_id AND s.currency = p_currency
        AND ((s.from_user_id = p_actor_user_id AND s.to_user_id = p_friend_user_id)
          OR (s.from_user_id = p_friend_user_id AND s.to_user_id = p_actor_user_id))), 0)
    INTO group_cash;
    SELECT COALESCE(SUM((CASE WHEN c.is_reversal THEN -1 ELSE 1 END)
      * CASE WHEN o.actor_user_id = p_actor_user_id
        THEN c.signed_group_balance_delta ELSE -c.signed_group_balance_delta END), 0)
    INTO group_cancellation_net
    FROM public.settlement_cancellations c
    JOIN public.settlement_operations o ON o.id = c.operation_id
    WHERE c.group_id = p_group_id AND c.currency = p_currency
      AND ((o.actor_user_id = p_actor_user_id AND o.friend_user_id = p_friend_user_id)
        OR (o.actor_user_id = p_friend_user_id AND o.friend_user_id = p_actor_user_id));
    RETURN group_cash + group_cancellation_net;
  END IF;
END;
$function$;

-- Lock-serialization trigger function: the settlement_scope_transfers branch is gone.
CREATE OR REPLACE FUNCTION public.serialize_settlement_balance_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  affected_user UUID;
BEGIN
  IF TG_TABLE_NAME = 'expenses' THEN
    FOR affected_user IN
      SELECT affected.user_id
      FROM (
        SELECT CASE WHEN TG_OP <> 'DELETE' THEN NEW.paid_by END AS user_id
        UNION
        SELECT CASE WHEN TG_OP <> 'INSERT' THEN OLD.paid_by END
        UNION
        SELECT gm.user_id
        FROM public.group_members gm
        WHERE TG_OP <> 'DELETE' AND NEW.group_id IS NOT NULL AND gm.group_id = NEW.group_id
        UNION
        SELECT gm.user_id
        FROM public.group_members gm
        WHERE TG_OP <> 'INSERT' AND OLD.group_id IS NOT NULL AND gm.group_id = OLD.group_id
      ) affected
      WHERE affected.user_id IS NOT NULL
      ORDER BY affected.user_id
    LOOP
      PERFORM private.settlement_user_write_lock(affected_user);
    END LOOP;
  ELSIF TG_TABLE_NAME = 'group_members' THEN
    FOR affected_user IN
      SELECT affected.user_id
      FROM (
        SELECT CASE WHEN TG_OP <> 'DELETE' THEN NEW.user_id END AS user_id
        UNION
        SELECT CASE WHEN TG_OP <> 'INSERT' THEN OLD.user_id END
        UNION
        SELECT gm.user_id
        FROM public.group_members gm
        WHERE TG_OP <> 'DELETE' AND gm.group_id = NEW.group_id
        UNION
        SELECT gm.user_id
        FROM public.group_members gm
        WHERE TG_OP <> 'INSERT' AND gm.group_id = OLD.group_id
      ) affected
      WHERE affected.user_id IS NOT NULL
      ORDER BY affected.user_id
    LOOP
      PERFORM private.settlement_user_write_lock(affected_user);
    END LOOP;
  ELSIF TG_TABLE_NAME = 'expense_splits' THEN
    FOR affected_user IN
      SELECT affected.user_id
      FROM (
        SELECT CASE WHEN TG_OP <> 'DELETE' THEN NEW.user_id END AS user_id
        UNION
        SELECT CASE WHEN TG_OP <> 'INSERT' THEN OLD.user_id END
      ) affected
      WHERE affected.user_id IS NOT NULL
      ORDER BY affected.user_id
    LOOP
      PERFORM private.settlement_user_write_lock(affected_user);
    END LOOP;
  ELSIF TG_TABLE_NAME = 'settlement_cancellations' THEN
    FOR affected_user IN
      SELECT affected.user_id
      FROM (
        SELECT o.actor_user_id AS user_id
        FROM public.settlement_operations o
        WHERE TG_OP <> 'DELETE' AND o.id = NEW.operation_id
        UNION
        SELECT o.friend_user_id
        FROM public.settlement_operations o
        WHERE TG_OP <> 'DELETE' AND o.id = NEW.operation_id
        UNION
        SELECT o.actor_user_id
        FROM public.settlement_operations o
        WHERE TG_OP <> 'INSERT' AND o.id = OLD.operation_id
        UNION
        SELECT o.friend_user_id
        FROM public.settlement_operations o
        WHERE TG_OP <> 'INSERT' AND o.id = OLD.operation_id
      ) affected
      WHERE affected.user_id IS NOT NULL
      ORDER BY affected.user_id
    LOOP
      PERFORM private.settlement_user_write_lock(affected_user);
    END LOOP;
  ELSIF TG_TABLE_NAME = 'settlements' THEN
    FOR affected_user IN
      SELECT affected.user_id
      FROM (
        SELECT CASE WHEN TG_OP <> 'DELETE' THEN NEW.from_user_id END AS user_id
        UNION
        SELECT CASE WHEN TG_OP <> 'DELETE' THEN NEW.to_user_id END
        UNION
        SELECT CASE WHEN TG_OP <> 'INSERT' THEN OLD.from_user_id END
        UNION
        SELECT CASE WHEN TG_OP <> 'INSERT' THEN OLD.to_user_id END
      ) affected
      WHERE affected.user_id IS NOT NULL
      ORDER BY affected.user_id
    LOOP
      PERFORM private.settlement_user_write_lock(affected_user);
    END LOOP;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

-- COMPAT (Step 2 removes): the p_transfers parameter stays so older apps that
-- pass it by name still resolve; a non-empty array raises
-- SETTLEMENT_TRANSFERS_FROZEN, an empty/omitted one is ignored. The request
-- fingerprint keeps its 'transfers' key so stored fingerprints of earlier
-- operations still match on retry. The receipt keeps 'transfers': [] for old
-- parsers. Transfer reads, group discovery and receipt rows are removed.
CREATE OR REPLACE FUNCTION public.commit_settlement_operation(p_payment_intent_id uuid, p_friend_id uuid, p_group_id uuid, p_mode text, p_amount numeric, p_currency text, p_date timestamp with time zone, p_expected_balance numeric, p_allocations jsonb, p_transfers jsonb DEFAULT '[]'::jsonb, p_cancellations jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  app_user_id UUID;
  v_operation_id UUID;
  commitment_id UUID;
  existing_operation public.settlement_operations%ROWTYPE;
  existing_commitment public.settlement_commitments%ROWTYPE;
  operation_reused BOOLEAN := false;
  fingerprint TEXT;
  allocation JSONB;
  cancellation JSONB;
  requested_allocations JSONB := '[]'::jsonb;
  requested_cancellations JSONB := '[]'::jsonb;
  expected_allocations JSONB := '[]'::jsonb;
  expected_cancellations JSONB := '[]'::jsonb;
  group_ids UUID[] := '{}'::UUID[];
  scope_group_id UUID;
  scope_balance NUMERIC;
  direct_balance NUMERIC;
  current_balance NUMERIC;
  current_cents BIGINT;
  expected_cents BIGINT;
  amount_cents BIGINT;
  remaining_cents BIGINT;
  payment_direction INTEGER;
  paid_cents BIGINT;
  residual_cents BIGINT;
  direct_paid_cents BIGINT := 0;
  cancellation_net_cents BIGINT := 0;
  direct_residual_cents BIGINT;
  full_payment BOOLEAN;
  allocation_group_id UUID;
  allocation_from UUID;
  allocation_to UUID;
  allocation_amount NUMERIC;
  allocation_currency TEXT;
  cancellation_group_id UUID;
  cancellation_amount NUMERIC;
  cancellation_currency TEXT;
  commitment_created_at TIMESTAMPTZ;
  settlement_direction TEXT;
  settlement_rows JSONB;
  cancellation_rows JSONB;
  affected_group_ids JSONB;
  scope_row RECORD;
BEGIN
  SELECT u.id INTO app_user_id FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid()) LIMIT 1;
  IF app_user_id IS NULL THEN RAISE EXCEPTION 'SETTLEMENT_UNAUTHENTICATED'; END IF;
  PERFORM private.settlement_pair_write_lock(app_user_id, p_friend_id);
  IF p_payment_intent_id IS NULL THEN RAISE EXCEPTION 'SETTLEMENT_PAYMENT_INTENT_REQUIRED'; END IF;
  IF p_friend_id IS NULL OR p_friend_id = app_user_id THEN RAISE EXCEPTION 'SETTLEMENT_FRIENDSHIP_REQUIRED'; END IF;
  IF p_mode NOT IN ('all_balances', 'group') THEN RAISE EXCEPTION 'SETTLEMENT_MODE_INVALID'; END IF;
  IF p_mode = 'all_balances' AND p_group_id IS NOT NULL THEN RAISE EXCEPTION 'SETTLEMENT_GROUP_SCOPE_INVALID'; END IF;
  IF p_mode = 'group' AND p_group_id IS NULL THEN RAISE EXCEPTION 'SETTLEMENT_GROUP_REQUIRED'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount <> ROUND(p_amount, 2) THEN RAISE EXCEPTION 'SETTLEMENT_AMOUNT_INVALID'; END IF;
  IF p_expected_balance IS NULL OR p_expected_balance <> ROUND(p_expected_balance, 2) THEN RAISE EXCEPTION 'SETTLEMENT_STALE_BALANCE'; END IF;
  IF p_currency IS NULL OR BTRIM(p_currency) = '' THEN RAISE EXCEPTION 'SETTLEMENT_CURRENCY_REQUIRED'; END IF;
  IF BTRIM(p_currency) <> 'USD' THEN RAISE EXCEPTION 'SETTLEMENT_CURRENCY_UNSUPPORTED'; END IF;
  IF jsonb_typeof(p_allocations) <> 'array' OR jsonb_array_length(p_allocations) = 0 THEN RAISE EXCEPTION 'SETTLEMENT_ALLOCATIONS_REQUIRED'; END IF;
  IF jsonb_typeof(COALESCE(p_transfers, '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'SETTLEMENT_TRANSFERS_INVALID'; END IF;
  IF jsonb_typeof(COALESCE(p_cancellations, '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION 'SETTLEMENT_TRANSFER_INVALID'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.friendships f WHERE f.status = 'accepted'
    AND ((f.user_id = app_user_id AND f.friend_id = p_friend_id)
      OR (f.user_id = p_friend_id AND f.friend_id = app_user_id)))
  THEN RAISE EXCEPTION 'SETTLEMENT_FRIENDSHIP_REQUIRED'; END IF;
  IF p_mode = 'group' AND NOT EXISTS (
    SELECT 1 FROM public.group_members a JOIN public.group_members b
      ON b.group_id = a.group_id AND b.user_id = p_friend_id
    WHERE a.group_id = p_group_id AND a.user_id = app_user_id)
  THEN RAISE EXCEPTION 'SETTLEMENT_GROUP_SCOPE_INVALID'; END IF;

  amount_cents := ROUND(p_amount * 100)::BIGINT;
  expected_cents := ROUND(p_expected_balance * 100)::BIGINT;
  fingerprint := md5(jsonb_build_object(
    'friendId', p_friend_id, 'groupId', p_group_id, 'mode', p_mode,
    'amount', p_amount, 'currency', p_currency, 'date', p_date,
    'expectedBalance', p_expected_balance, 'allocations', p_allocations,
    'transfers', COALESCE(p_transfers, '[]'::jsonb),
    'cancellations', COALESCE(p_cancellations, '[]'::jsonb))::TEXT);

  -- Idempotency is checked before any recomputation. The unique-key insert
  -- waits for a concurrent winner, then the locked row is the receipt source.
  INSERT INTO public.settlement_operations (
    actor_user_id, friend_user_id, group_id, mode, currency,
    expected_balance, requested_payment_amount, payment_intent_id,
    request_fingerprint)
  VALUES (app_user_id, p_friend_id, p_group_id, p_mode, p_currency,
    p_expected_balance, p_amount, p_payment_intent_id, fingerprint)
  ON CONFLICT (actor_user_id, payment_intent_id) DO NOTHING
  RETURNING id INTO v_operation_id;

  IF v_operation_id IS NULL THEN
    SELECT * INTO existing_operation FROM public.settlement_operations
    WHERE actor_user_id = app_user_id AND payment_intent_id = p_payment_intent_id
    FOR UPDATE;
    IF existing_operation.id IS NULL THEN RAISE EXCEPTION 'SETTLEMENT_OPERATION_INVALID'; END IF;
    IF existing_operation.friend_user_id <> p_friend_id
       OR existing_operation.group_id IS DISTINCT FROM p_group_id
       OR existing_operation.mode <> p_mode
       OR existing_operation.currency <> p_currency
       OR existing_operation.requested_payment_amount <> p_amount
       OR existing_operation.expected_balance <> p_expected_balance
       OR (existing_operation.request_fingerprint IS NOT NULL
           AND existing_operation.request_fingerprint <> fingerprint)
    THEN RAISE EXCEPTION 'SETTLEMENT_PAYMENT_INTENT_REUSED_WITH_DIFFERENT_PAYMENT'; END IF;
    v_operation_id := existing_operation.id;
    operation_reused := true;
  ELSE
    -- Lock the pair in deterministic UUID order before reading any scope.
    PERFORM 1 FROM public.users u
    WHERE u.id IN (app_user_id, p_friend_id) ORDER BY u.id FOR UPDATE;

    IF p_mode = 'all_balances' THEN
      SELECT COALESCE(array_agg(group_id ORDER BY group_id), '{}'::UUID[])
      INTO group_ids FROM (
        SELECT DISTINCT e.group_id AS group_id
        FROM public.expenses e
        JOIN public.group_members a ON a.group_id = e.group_id AND a.user_id = app_user_id
        JOIN public.group_members b ON b.group_id = e.group_id AND b.user_id = p_friend_id
        WHERE e.group_id IS NOT NULL AND e.deleted_at IS NULL AND e.currency = p_currency
          AND e.paid_by IN (app_user_id, p_friend_id)
        UNION SELECT DISTINCT s.group_id
        FROM public.settlements s
        JOIN public.group_members a ON a.group_id = s.group_id AND a.user_id = app_user_id
        JOIN public.group_members b ON b.group_id = s.group_id AND b.user_id = p_friend_id
        WHERE s.group_id IS NOT NULL AND s.currency = p_currency
          AND ((s.from_user_id = app_user_id AND s.to_user_id = p_friend_id)
            OR (s.from_user_id = p_friend_id AND s.to_user_id = app_user_id))
        UNION SELECT DISTINCT c.group_id
        FROM public.settlement_cancellations c
        JOIN public.settlement_operations o ON o.id = c.operation_id
        JOIN public.group_members a ON a.group_id = c.group_id AND a.user_id = app_user_id
        JOIN public.group_members b ON b.group_id = c.group_id AND b.user_id = p_friend_id
        WHERE c.currency = p_currency AND NOT c.is_reversal
          AND ((o.actor_user_id = app_user_id AND o.friend_user_id = p_friend_id)
            OR (o.actor_user_id = p_friend_id AND o.friend_user_id = app_user_id))
      ) groups;
    ELSE
      group_ids := ARRAY[p_group_id];
    END IF;

    direct_balance := private.settlement_pair_scope_balance(app_user_id, p_friend_id, NULL, p_currency);
    current_balance := CASE WHEN p_mode = 'group' THEN
      private.settlement_pair_scope_balance(app_user_id, p_friend_id, p_group_id, p_currency)
      ELSE direct_balance + COALESCE((SELECT SUM(private.settlement_pair_scope_balance(
        app_user_id, p_friend_id, g, p_currency)) FROM unnest(group_ids) AS ids(g)), 0) END;
    current_cents := ROUND(current_balance * 100)::BIGINT;
    IF current_cents <> expected_cents THEN RAISE EXCEPTION 'SETTLEMENT_STALE_BALANCE'; END IF;
    IF current_cents = 0 OR amount_cents > ABS(current_cents) THEN
      RAISE EXCEPTION 'SETTLEMENT_ALLOCATION_OVER_BALANCE';
    END IF;
    payment_direction := CASE WHEN current_cents > 0 THEN 1 ELSE -1 END;
    full_payment := p_mode = 'all_balances' AND amount_cents = ABS(current_cents);
    -- Compatibility only (remove in Step 2): scope transfers are retired, so
    -- any non-empty transfer payload (apps < v1.0.24) is rejected, including
    -- on full payments. An empty or omitted p_transfers is ignored.
    IF jsonb_array_length(COALESCE(p_transfers, '[]'::jsonb)) > 0 THEN
      RAISE EXCEPTION 'SETTLEMENT_TRANSFERS_FROZEN';
    END IF;
    IF NOT full_payment AND jsonb_array_length(COALESCE(p_cancellations, '[]'::jsonb)) > 0 THEN
      RAISE EXCEPTION 'SETTLEMENT_TRANSFERS_NOT_ALLOWED';
    END IF;

    -- Direct first, then smallest same-direction group, with UUID tie-break.
    remaining_cents := amount_cents;
    scope_balance := direct_balance;
    IF p_mode = 'all_balances' AND scope_balance <> 0
       AND SIGN(ROUND(scope_balance * 100)::BIGINT) = payment_direction THEN
      paid_cents := LEAST(ABS(ROUND(scope_balance * 100)::BIGINT), remaining_cents);
      direct_paid_cents := paid_cents;
      expected_allocations := expected_allocations || jsonb_build_array(jsonb_build_object(
        'groupId', NULL, 'fromUserId', CASE WHEN payment_direction < 0 THEN app_user_id ELSE p_friend_id END,
        'toUserId', CASE WHEN payment_direction < 0 THEN p_friend_id ELSE app_user_id END,
        'amount', paid_cents::NUMERIC / 100, 'currency', p_currency));
      remaining_cents := remaining_cents - paid_cents;
    END IF;
    FOR scope_row IN
      SELECT g AS group_id, private.settlement_pair_scope_balance(app_user_id, p_friend_id, g, p_currency) AS balance
      FROM unnest(group_ids) AS ids(g)
      WHERE private.settlement_pair_scope_balance(app_user_id, p_friend_id, g, p_currency) <> 0
      ORDER BY ABS(private.settlement_pair_scope_balance(app_user_id, p_friend_id, g, p_currency) * 100), g
    LOOP
      EXIT WHEN remaining_cents = 0;
      IF SIGN(ROUND(scope_row.balance * 100)::BIGINT) = payment_direction THEN
        paid_cents := LEAST(ABS(ROUND(scope_row.balance * 100)::BIGINT), remaining_cents);
        expected_allocations := expected_allocations || jsonb_build_array(jsonb_build_object(
          'groupId', scope_row.group_id, 'fromUserId', CASE WHEN payment_direction < 0 THEN app_user_id ELSE p_friend_id END,
          'toUserId', CASE WHEN payment_direction < 0 THEN p_friend_id ELSE app_user_id END,
          'amount', paid_cents::NUMERIC / 100, 'currency', p_currency));
        remaining_cents := remaining_cents - paid_cents;
      END IF;
    END LOOP;
    IF remaining_cents <> 0 THEN RAISE EXCEPTION 'SETTLEMENT_ALLOCATION_INVALID'; END IF;

    IF full_payment THEN
      FOR scope_row IN
        SELECT g AS group_id, private.settlement_pair_scope_balance(app_user_id, p_friend_id, g, p_currency) AS balance
        FROM unnest(group_ids) AS ids(g)
        WHERE private.settlement_pair_scope_balance(app_user_id, p_friend_id, g, p_currency) <> 0
        ORDER BY ABS(private.settlement_pair_scope_balance(app_user_id, p_friend_id, g, p_currency) * 100), g
      LOOP
        scope_group_id := scope_row.group_id;
        scope_balance := scope_row.balance;
        paid_cents := COALESCE((SELECT SUM((item->>'amount')::NUMERIC * 100)::BIGINT
          FROM jsonb_array_elements(expected_allocations) item
          WHERE NULLIF(item->>'groupId', '')::UUID = scope_group_id), 0);
        residual_cents := ROUND(scope_balance * 100)::BIGINT - payment_direction * paid_cents;
        IF residual_cents <> 0 THEN
          cancellation_net_cents := cancellation_net_cents + residual_cents;
          -- Dedicated surface: a cancellation names the cleared scope and
          -- amount only in the request; the commit stores the signed effect
          -- captured from the settled snapshot.
          expected_cancellations := expected_cancellations || jsonb_build_array(jsonb_build_object(
            'groupId', scope_group_id,
            'amount', ABS(residual_cents)::NUMERIC / 100,
            'currency', p_currency));
        END IF;
      END LOOP;
      direct_residual_cents := ROUND(direct_balance * 100)::BIGINT
        - payment_direction * direct_paid_cents;
      IF direct_residual_cents + cancellation_net_cents <> 0 THEN
        RAISE EXCEPTION 'SETTLEMENT_TRANSFER_INVALID';
      END IF;
    END IF;

    -- Normalize only the contract fields. Unknown fields and duplicate
    -- scopes cannot alter the server-owned plan because the normalized arrays
    -- must equal the recomputed arrays exactly.
    FOR allocation IN SELECT value FROM jsonb_array_elements(p_allocations) LOOP
      IF jsonb_typeof(allocation) <> 'object' OR EXISTS (
        SELECT 1 FROM jsonb_object_keys(allocation) key
        WHERE key NOT IN ('groupId', 'fromUserId', 'toUserId', 'amount', 'currency'))
      THEN RAISE EXCEPTION 'SETTLEMENT_ALLOCATION_INVALID'; END IF;
      allocation_group_id := NULLIF(allocation->>'groupId', '')::UUID;
      allocation_from := NULLIF(allocation->>'fromUserId', '')::UUID;
      allocation_to := NULLIF(allocation->>'toUserId', '')::UUID;
      allocation_amount := (allocation->>'amount')::NUMERIC;
      allocation_currency := allocation->>'currency';
      IF allocation_from IS NULL OR allocation_to IS NULL OR allocation_from = allocation_to
         OR allocation_from NOT IN (app_user_id, p_friend_id) OR allocation_to NOT IN (app_user_id, p_friend_id)
         OR allocation_amount IS NULL OR allocation_amount <= 0 OR allocation_amount <> ROUND(allocation_amount, 2)
         OR allocation_currency <> p_currency THEN RAISE EXCEPTION 'SETTLEMENT_ALLOCATION_INVALID'; END IF;
      IF p_mode = 'group' AND allocation_group_id IS DISTINCT FROM p_group_id THEN RAISE EXCEPTION 'SETTLEMENT_GROUP_SCOPE_INVALID'; END IF;
      IF allocation_group_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.group_members a JOIN public.group_members b
          ON b.group_id = a.group_id AND b.user_id = p_friend_id
        WHERE a.group_id = allocation_group_id AND a.user_id = app_user_id)
      THEN RAISE EXCEPTION 'SETTLEMENT_GROUP_SCOPE_INVALID'; END IF;
      requested_allocations := requested_allocations || jsonb_build_array(jsonb_build_object(
        'groupId', allocation_group_id, 'fromUserId', allocation_from, 'toUserId', allocation_to,
        'amount', allocation_amount, 'currency', allocation_currency));
    END LOOP;
    IF requested_allocations <> expected_allocations THEN RAISE EXCEPTION 'SETTLEMENT_ALLOCATION_INVALID'; END IF;

    FOR cancellation IN SELECT value FROM jsonb_array_elements(COALESCE(p_cancellations, '[]'::jsonb)) LOOP
      IF jsonb_typeof(cancellation) <> 'object' OR EXISTS (
        SELECT 1 FROM jsonb_object_keys(cancellation) key
        WHERE key NOT IN ('groupId', 'amount', 'currency'))
      THEN RAISE EXCEPTION 'SETTLEMENT_TRANSFER_INVALID'; END IF;
      cancellation_group_id := NULLIF(cancellation->>'groupId', '')::UUID;
      cancellation_amount := (cancellation->>'amount')::NUMERIC;
      cancellation_currency := cancellation->>'currency';
      IF cancellation_group_id IS NULL
         OR cancellation_amount IS NULL OR cancellation_amount <= 0
         OR ABS(cancellation_amount - ROUND(cancellation_amount, 2)) > 0.000000001
         OR cancellation_currency <> p_currency
      THEN RAISE EXCEPTION 'SETTLEMENT_TRANSFER_INVALID'; END IF;
      cancellation_amount := ROUND(cancellation_amount, 2);
      IF NOT EXISTS (
        SELECT 1 FROM public.group_members a JOIN public.group_members b
          ON b.group_id = a.group_id AND b.user_id = p_friend_id
        WHERE a.group_id = cancellation_group_id AND a.user_id = app_user_id)
      THEN RAISE EXCEPTION 'SETTLEMENT_GROUP_SCOPE_INVALID'; END IF;
      requested_cancellations := requested_cancellations || jsonb_build_array(jsonb_build_object(
        'groupId', cancellation_group_id, 'amount', cancellation_amount, 'currency', cancellation_currency));
    END LOOP;
    IF requested_cancellations <> expected_cancellations THEN RAISE EXCEPTION 'SETTLEMENT_TRANSFER_INVALID'; END IF;

    -- Re-read immediately before the first write. Expense and settlement
    -- writers do not share this function's user-row lock, so this closes the
    -- validation window for any committed balance mutation observed before
    -- the atomic inserts begin.
    direct_balance := private.settlement_pair_scope_balance(app_user_id, p_friend_id, NULL, p_currency);
    current_balance := CASE WHEN p_mode = 'group' THEN
      private.settlement_pair_scope_balance(app_user_id, p_friend_id, p_group_id, p_currency)
      ELSE direct_balance + COALESCE((SELECT SUM(private.settlement_pair_scope_balance(
        app_user_id, p_friend_id, g, p_currency)) FROM unnest(group_ids) AS ids(g)), 0) END;
    IF ROUND(current_balance * 100)::BIGINT <> expected_cents THEN
      RAISE EXCEPTION 'SETTLEMENT_STALE_BALANCE';
    END IF;

    INSERT INTO public.settlement_commitments (payment_intent_id, actor_user_id, friend_user_id, amount, currency, date)
    VALUES (p_payment_intent_id, app_user_id, p_friend_id, p_amount, p_currency, p_date)
    RETURNING id INTO commitment_id;
    FOR allocation IN SELECT value FROM jsonb_array_elements(expected_allocations) LOOP
      INSERT INTO public.settlements (group_id, from_user_id, to_user_id, amount, currency, date, commitment_id, operation_id)
      VALUES (NULLIF(allocation->>'groupId', '')::UUID, (allocation->>'fromUserId')::UUID,
        (allocation->>'toUserId')::UUID, (allocation->>'amount')::NUMERIC,
        allocation->>'currency', p_date, commitment_id, v_operation_id);
    END LOOP;
    FOR cancellation IN SELECT value FROM jsonb_array_elements(expected_cancellations) LOOP
      -- Cash rows have just been inserted. Re-read this scope so each row
      -- captures its own post-payment residual; do not reuse the planner's
      -- last residual across multiple groups.
      scope_balance := private.settlement_pair_scope_balance(
        app_user_id, p_friend_id, (cancellation->>'groupId')::UUID, p_currency);
      residual_cents := ROUND(scope_balance * 100)::BIGINT;
      -- Legacy column order retained in this comment for migration contract
      -- readers; the write also records the immutable signed effect.
      -- INSERT INTO public.settlement_cancellations (operation_id, group_id, amount, currency, note)
      INSERT INTO public.settlement_cancellations (operation_id, group_id, amount, signed_group_balance_delta, currency, note)
      VALUES (v_operation_id, (cancellation->>'groupId')::UUID,
        (cancellation->>'amount')::NUMERIC, -residual_cents::NUMERIC / 100, cancellation->>'currency',
        'Full friend settlement balance cancellation');
    END LOOP;
  END IF;

  SELECT * INTO existing_commitment FROM public.settlement_commitments
  WHERE actor_user_id = app_user_id AND payment_intent_id = p_payment_intent_id FOR UPDATE;
  IF existing_commitment.id IS NULL THEN RAISE EXCEPTION 'SETTLEMENT_OPERATION_INVALID'; END IF;
  commitment_id := existing_commitment.id;
  SELECT existing_commitment.created_at INTO commitment_created_at;
  SELECT CASE WHEN s.from_user_id = app_user_id THEN 'you_paid_friend' ELSE 'friend_paid_you' END
    INTO settlement_direction FROM public.settlements s
    WHERE s.operation_id = v_operation_id ORDER BY s.created_at, s.id LIMIT 1;
  IF settlement_direction IS NULL THEN settlement_direction := CASE WHEN p_expected_balance < 0
    THEN 'you_paid_friend' ELSE 'friend_paid_you' END; END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', s.id, 'operationId', s.operation_id,
    'groupId', s.group_id, 'fromUserId', s.from_user_id, 'toUserId', s.to_user_id,
    'amount', s.amount, 'currency', s.currency, 'date', s.date, 'notes', s.notes,
    'createdAt', s.created_at) ORDER BY s.created_at, s.id), '[]'::jsonb)
    INTO settlement_rows FROM public.settlements s WHERE s.operation_id = v_operation_id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'operationId', c.operation_id,
    'groupId', c.group_id, 'amount', c.amount, 'signedGroupBalanceDelta', c.signed_group_balance_delta, 'currency', c.currency,
    'note', c.note, 'createdAt', c.created_at) ORDER BY c.amount, c.group_id), '[]'::jsonb)
    INTO cancellation_rows FROM public.settlement_cancellations c
    WHERE c.operation_id = v_operation_id AND NOT c.is_reversal;
  SELECT COALESCE(jsonb_agg(group_id ORDER BY group_id), '[]'::jsonb) INTO affected_group_ids
  FROM (SELECT DISTINCT s.group_id FROM public.settlements s WHERE s.operation_id = v_operation_id AND s.group_id IS NOT NULL
    UNION SELECT DISTINCT c.group_id FROM public.settlement_cancellations c WHERE c.operation_id = v_operation_id AND NOT c.is_reversal) groups;
  RETURN jsonb_build_object('paymentIntentId', p_payment_intent_id, 'reused', operation_reused,
    'committedAt', commitment_created_at, 'totalAmount', existing_commitment.amount,
    'currency', existing_commitment.currency, 'direction', settlement_direction,
    'settlements', settlement_rows, 'operationId', v_operation_id, 'mode', p_mode,
    'affectedGroupIds', affected_group_ids,
    -- Compatibility only (remove in Step 2): older apps read this key.
    'transfers', '[]'::jsonb,
    'cancellations', cancellation_rows);
END;
$function$;

-- COMPAT (Step 2 removes): zero-net transfer-only commits (apps < v1.0.24)
-- cannot succeed any more. The function keeps its signature and its original
-- request validation, so malformed calls fail with the same errors as before,
-- and every well-formed call raises SETTLEMENT_TRANSFERS_FROZEN, the error
-- commit_settlement_operation raises for a transfer payload. Dropping it
-- instead would surface as an unmapped missing-function error in those apps.
CREATE OR REPLACE FUNCTION public.commit_zero_net_settlement_operation(p_payment_intent_id uuid, p_friend_id uuid, p_currency text, p_date timestamp with time zone, p_expected_balance numeric, p_transfers jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  app_user_id UUID;
BEGIN
  SELECT u.id INTO app_user_id
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
  LIMIT 1;
  IF app_user_id IS NULL THEN RAISE EXCEPTION 'SETTLEMENT_UNAUTHENTICATED'; END IF;
  IF p_payment_intent_id IS NULL THEN RAISE EXCEPTION 'SETTLEMENT_PAYMENT_INTENT_REQUIRED'; END IF;
  IF p_currency IS NULL OR BTRIM(p_currency) = '' THEN RAISE EXCEPTION 'SETTLEMENT_CURRENCY_REQUIRED'; END IF;
  IF p_currency <> 'USD' THEN RAISE EXCEPTION 'SETTLEMENT_CURRENCY_UNSUPPORTED'; END IF;
  IF p_expected_balance IS NULL OR p_expected_balance <> 0 THEN RAISE EXCEPTION 'SETTLEMENT_STALE_BALANCE'; END IF;
  IF jsonb_typeof(p_transfers) <> 'array' OR jsonb_array_length(p_transfers) = 0 THEN
    RAISE EXCEPTION 'SETTLEMENT_TRANSFERS_REQUIRED';
  END IF;
  -- Scope transfers are retired; this entry point can no longer commit anything.
  RAISE EXCEPTION 'SETTLEMENT_TRANSFERS_FROZEN';
END;
$function$;

-- Reversal: no converted-leg exclusion in the stale-balance guard and no transfer mirroring.
CREATE OR REPLACE FUNCTION public.reverse_settlement_operation(p_operation_id uuid, p_expected_balance numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  app_user_id UUID;
  operation_row public.settlement_operations%ROWTYPE;
  reversal_row public.settlement_operation_reversals%ROWTYPE;
  reversal_settlement_count INTEGER := 0;
  actor_current_balance NUMERIC;
  caller_current_balance NUMERIC;
  actor_expected_after NUMERIC;
  caller_expected_after NUMERIC;
  cash_effect_actor NUMERIC := 0;
  cash_has_rows BOOLEAN := FALSE;
  is_actor BOOLEAN := FALSE;
BEGIN
  SELECT u.id INTO app_user_id FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid()) LIMIT 1;
  IF app_user_id IS NULL THEN RAISE EXCEPTION 'SETTLEMENT_UNAUTHENTICATED'; END IF;

  SELECT * INTO operation_row FROM public.settlement_operations
  WHERE id = p_operation_id FOR UPDATE;
  IF operation_row.id IS NULL THEN RAISE EXCEPTION 'SETTLEMENT_OPERATION_NOT_FOUND'; END IF;
  IF app_user_id <> operation_row.actor_user_id
     AND app_user_id <> operation_row.friend_user_id THEN
    RAISE EXCEPTION 'SETTLEMENT_REVERSAL_UNAUTHORIZED';
  END IF;
  PERFORM private.settlement_pair_write_lock(operation_row.actor_user_id, operation_row.friend_user_id);
  IF operation_row.status = 'reversed' THEN
    SELECT * INTO reversal_row FROM public.settlement_operation_reversals
    WHERE operation_id = operation_row.id;
    RETURN jsonb_build_object('operationId', operation_row.id, 'status', 'reversed',
      'reversedAt', reversal_row.created_at, 'reused', true);
  END IF;
  IF operation_row.status <> 'committed' THEN
    RAISE EXCEPTION 'SETTLEMENT_OPERATION_INVALID_STATUS';
  END IF;
  IF p_expected_balance IS NULL OR p_expected_balance <> ROUND(p_expected_balance, 2) THEN
    RAISE EXCEPTION 'SETTLEMENT_STALE_BALANCE';
  END IF;
  is_actor := (app_user_id = operation_row.actor_user_id);

  SELECT COUNT(*) > 0,
    COALESCE(SUM(CASE WHEN s.from_user_id = operation_row.actor_user_id
      THEN s.amount ELSE -s.amount END), 0)
  INTO cash_has_rows, cash_effect_actor
  FROM public.settlements s
  WHERE s.operation_id = operation_row.id
    AND (s.notes IS NULL OR s.notes NOT LIKE 'Reversal of settlement operation %');
  IF NOT cash_has_rows OR operation_row.requested_payment_amount IS NULL
     OR operation_row.requested_payment_amount = 0 OR cash_effect_actor = 0 THEN
    actor_expected_after := operation_row.expected_balance;
  ELSIF cash_effect_actor > 0 THEN
    actor_expected_after := operation_row.expected_balance + operation_row.requested_payment_amount;
  ELSE
    actor_expected_after := operation_row.expected_balance - operation_row.requested_payment_amount;
  END IF;
  caller_expected_after := CASE WHEN is_actor THEN actor_expected_after ELSE -actor_expected_after END;
  IF ROUND(p_expected_balance, 2) <> ROUND(caller_expected_after, 2) THEN
    RAISE EXCEPTION 'SETTLEMENT_STALE_BALANCE';
  END IF;

  SELECT COALESCE((SELECT SUM(CASE
    WHEN e.paid_by = operation_row.actor_user_id THEN COALESCE(friend_split.amount, 0)
    WHEN e.paid_by = operation_row.friend_user_id THEN -COALESCE(current_split.amount, 0)
    ELSE 0 END)
    FROM public.expenses e
    LEFT JOIN public.expense_splits current_split ON current_split.expense_id = e.id
      AND current_split.user_id = operation_row.actor_user_id
      AND (current_split.amount > 0 OR e.paid_by = operation_row.actor_user_id)
    LEFT JOIN public.expense_splits friend_split ON friend_split.expense_id = e.id
      AND friend_split.user_id = operation_row.friend_user_id
      AND (friend_split.amount > 0 OR e.paid_by = operation_row.friend_user_id)
    WHERE e.deleted_at IS NULL AND e.group_id IS NULL AND e.currency = operation_row.currency
      AND (COALESCE(current_split.amount, 0) > 0 OR e.paid_by = operation_row.actor_user_id)
      AND (COALESCE(friend_split.amount, 0) > 0 OR e.paid_by = operation_row.friend_user_id)), 0)
  + COALESCE((SELECT SUM(CASE WHEN s.from_user_id = operation_row.actor_user_id
      THEN s.amount ELSE -s.amount END) FROM public.settlements s
    WHERE s.group_id IS NULL AND s.currency = operation_row.currency
      AND ((s.from_user_id = operation_row.actor_user_id AND s.to_user_id = operation_row.friend_user_id)
        OR (s.from_user_id = operation_row.friend_user_id AND s.to_user_id = operation_row.actor_user_id))), 0)
  + COALESCE((SELECT SUM(CASE
      WHEN e.paid_by = operation_row.actor_user_id THEN COALESCE(friend_split.amount, 0)
      WHEN e.paid_by = operation_row.friend_user_id THEN -COALESCE(current_split.amount, 0)
      ELSE 0 END)
    FROM public.expenses e
    JOIN public.group_members actor_member ON actor_member.group_id = e.group_id
      AND actor_member.user_id = operation_row.actor_user_id
    JOIN public.group_members friend_member ON friend_member.group_id = e.group_id
      AND friend_member.user_id = operation_row.friend_user_id
    LEFT JOIN public.expense_splits friend_split ON friend_split.expense_id = e.id
      AND friend_split.user_id = operation_row.friend_user_id
    LEFT JOIN public.expense_splits current_split ON current_split.expense_id = e.id
      AND current_split.user_id = operation_row.actor_user_id
    WHERE e.deleted_at IS NULL AND e.currency = operation_row.currency
      AND e.paid_by IN (operation_row.actor_user_id, operation_row.friend_user_id)), 0)
  + COALESCE((SELECT SUM(CASE WHEN s.from_user_id = operation_row.friend_user_id THEN -s.amount
      WHEN s.to_user_id = operation_row.friend_user_id THEN s.amount ELSE 0 END)
    FROM public.settlements s
    JOIN public.group_members actor_member ON actor_member.group_id = s.group_id
      AND actor_member.user_id = operation_row.actor_user_id
    JOIN public.group_members friend_member ON friend_member.group_id = s.group_id
      AND friend_member.user_id = operation_row.friend_user_id
    WHERE s.currency = operation_row.currency
      AND ((s.from_user_id = operation_row.actor_user_id AND s.to_user_id = operation_row.friend_user_id)
        OR (s.from_user_id = operation_row.friend_user_id AND s.to_user_id = operation_row.actor_user_id))), 0)
  INTO actor_current_balance;
  caller_current_balance := CASE WHEN is_actor THEN actor_current_balance ELSE -actor_current_balance END;
  IF ROUND(caller_current_balance, 2) <> ROUND(p_expected_balance, 2) THEN
    RAISE EXCEPTION 'SETTLEMENT_STALE_BALANCE';
  END IF;

  INSERT INTO public.settlement_operation_reversals (operation_id, actor_user_id)
  VALUES (operation_row.id, app_user_id) RETURNING * INTO reversal_row;
  INSERT INTO public.settlements (group_id, from_user_id, to_user_id, amount, currency,
    date, notes, operation_id)
  SELECT s.group_id, s.to_user_id, s.from_user_id, s.amount, s.currency, NOW(),
    'Reversal of settlement operation ' || operation_row.id, s.operation_id
  FROM public.settlements s WHERE s.operation_id = operation_row.id;
  GET DIAGNOSTICS reversal_settlement_count = ROW_COUNT;
  INSERT INTO public.settlement_cancellations (operation_id, group_id, amount, signed_group_balance_delta, currency,
    note, is_reversal)
  SELECT c.operation_id, c.group_id, c.amount, c.signed_group_balance_delta, c.currency,
    'Reversal of settlement operation ' || operation_row.id, true
  FROM public.settlement_cancellations c
  WHERE c.operation_id = operation_row.id AND c.is_reversal = false;
  UPDATE public.settlement_operations SET status = 'reversed', reversed_at = reversal_row.created_at
  WHERE id = operation_row.id;
  RETURN jsonb_build_object('operationId', operation_row.id, 'status', 'reversed',
    'reversedAt', reversal_row.created_at, 'reused', false,
    'reversalSettlementCount', reversal_settlement_count);
END;
$function$;

-- Friend detail: settlement rows no longer carry a backfilledTransferId key
-- (it was always null; old readers only use it when truthy).
CREATE OR REPLACE FUNCTION public.get_friend_detail_read_model(p_friend_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  app_user_id uuid;
BEGIN
  SELECT u.id
  INTO app_user_id
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
  LIMIT 1;

  IF app_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.friendships f
    WHERE f.status = 'accepted'
      AND (
        (f.user_id = app_user_id AND f.friend_id = p_friend_id)
        OR (f.user_id = p_friend_id AND f.friend_id = app_user_id)
      )
  ) THEN
    RETURN NULL;
  END IF;

  RETURN (
    WITH friend_profile AS (
      SELECT u.*
      FROM public.users u
      WHERE u.id = p_friend_id
    ),
    shared_expenses AS (
      SELECT
        e.*,
        COALESCE(current_split.amount, 0) AS your_share,
        COALESCE(friend_split.amount, 0) AS friend_share
      FROM public.expenses e
      LEFT JOIN public.expense_splits current_split
        ON current_split.expense_id = e.id
       AND current_split.user_id = app_user_id
      LEFT JOIN public.expense_splits friend_split
        ON friend_split.expense_id = e.id
       AND friend_split.user_id = p_friend_id
      WHERE e.deleted_at IS NULL
        AND e.group_id IS NULL
        AND (COALESCE(current_split.amount, 0) > 0 OR e.paid_by = app_user_id)
        AND (COALESCE(friend_split.amount, 0) > 0 OR e.paid_by = p_friend_id)
    ),
    group_expenses AS (
      SELECT
        e.*,
        COALESCE(current_split.amount, 0) AS your_share,
        COALESCE(friend_split.amount, 0) AS friend_share
      FROM public.expenses e
      LEFT JOIN public.expense_splits current_split
        ON current_split.expense_id = e.id
       AND current_split.user_id = app_user_id
      LEFT JOIN public.expense_splits friend_split
        ON friend_split.expense_id = e.id
       AND friend_split.user_id = p_friend_id
      WHERE e.deleted_at IS NULL
        AND e.group_id IS NOT NULL
        AND (COALESCE(current_split.amount, 0) > 0 OR e.paid_by = app_user_id)
        AND (COALESCE(friend_split.amount, 0) > 0 OR e.paid_by = p_friend_id)
    ),
    pair_settlements AS (
      SELECT s.*,
        CASE WHEN s.from_user_id = app_user_id
          THEN 'you_paid_friend'
          ELSE 'friend_paid_you'
        END AS direction
      FROM public.settlements s
      WHERE s.group_id IS NULL
        AND (
          (s.from_user_id = app_user_id AND s.to_user_id = p_friend_id)
          OR (s.from_user_id = p_friend_id AND s.to_user_id = app_user_id)
        )
    ),
    group_settlements AS (
      SELECT s.*,
        CASE WHEN s.from_user_id = app_user_id
          THEN 'you_paid_friend'
          ELSE 'friend_paid_you'
        END AS direction
      FROM public.settlements s
      WHERE s.group_id IS NOT NULL
        AND (
          (s.from_user_id = app_user_id AND s.to_user_id = p_friend_id)
          OR (s.from_user_id = p_friend_id AND s.to_user_id = app_user_id)
        )
    ),
    balance AS (
      SELECT COALESCE((
        SELECT SUM(
          CASE
            WHEN e.paid_by = app_user_id THEN e.friend_share
            WHEN e.paid_by = p_friend_id THEN -e.your_share
            ELSE 0
          END
        )
        FROM shared_expenses e
      ), 0)
      + COALESCE((
        SELECT SUM(
          CASE WHEN s.from_user_id = app_user_id THEN s.amount ELSE -s.amount END
        )
        FROM pair_settlements s
      ), 0) AS raw_balance
    ),
    normalized_balance AS (
      SELECT CASE WHEN ABS(raw_balance) < 0.01 THEN 0 ELSE raw_balance END AS value
      FROM balance
    ),
    expense_projection AS (
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'id', e.id, 'groupId', e.group_id, 'description', e.description,
          'amount', e.amount, 'currency', e.currency, 'paidBy', e.paid_by,
          'createdBy', e.created_by, 'category', e.category, 'date', e.date, 'effectiveDate', e.effective_date, 'recurringRuleId', e.recurring_rule_id, 'scheduledFor', e.scheduled_for,
          'imageUrl', e.image_url, 'notes', e.notes, 'createdAt', e.created_at,
          'updatedAt', e.updated_at, 'yourShare', e.your_share,
          'friendShare', e.friend_share,
          'paidByName', CASE WHEN e.paid_by = app_user_id THEN 'You' ELSE COALESCE(payer.name, 'Unknown') END,
          'groupName', group_row.name
        ) ORDER BY e.date DESC, e.id DESC
      ), '[]'::jsonb) AS value
      FROM shared_expenses e
      LEFT JOIN public.groups group_row ON group_row.id = e.group_id
      LEFT JOIN public.users payer ON payer.id = e.paid_by
    ),
    group_expense_projection AS (
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'id', e.id, 'groupId', e.group_id, 'description', e.description,
          'amount', e.amount, 'currency', e.currency, 'paidBy', e.paid_by,
          'createdBy', e.created_by, 'category', e.category, 'date', e.date, 'effectiveDate', e.effective_date, 'recurringRuleId', e.recurring_rule_id, 'scheduledFor', e.scheduled_for,
          'imageUrl', e.image_url, 'notes', e.notes, 'createdAt', e.created_at,
          'updatedAt', e.updated_at, 'yourShare', e.your_share,
          'friendShare', e.friend_share,
          'paidByName', CASE WHEN e.paid_by = app_user_id THEN 'You' ELSE COALESCE(payer.name, 'Group member') END,
          'groupName', group_row.name
        ) ORDER BY e.date DESC, e.id DESC
      ), '[]'::jsonb) AS value
      FROM group_expenses e
      LEFT JOIN public.groups group_row ON group_row.id = e.group_id
      LEFT JOIN public.users payer ON payer.id = e.paid_by
    ),
    settlement_projection AS (
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'id', s.id, 'groupId', s.group_id, 'operationId', s.operation_id,
          'amount', s.amount, 'currency', s.currency, 'date', s.date,
          'notes', s.notes, 'createdAt', s.created_at, 'direction', s.direction
        ) ORDER BY s.date DESC, s.id DESC
      ), '[]'::jsonb) AS value
      FROM pair_settlements s
    ),
    group_settlement_projection AS (
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'id', s.id, 'groupId', s.group_id, 'groupName', group_row.name,
          'operationId', s.operation_id, 'amount', s.amount,
          'currency', s.currency, 'date', s.date, 'notes', s.notes,
          'createdAt', s.created_at, 'direction', s.direction
        ) ORDER BY s.date DESC, s.id DESC
      ), '[]'::jsonb) AS value
      FROM group_settlements s
      LEFT JOIN public.groups group_row ON group_row.id = s.group_id
    ),
    activity_projection AS (
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'id', a.id, 'activityType', a.type, 'targetId', a.target_id,
          'groupId', a.group_id, 'groupName', a.group_name,
          'description', a.description, 'amount', a.amount,
          'userId', a.user_id, 'userName', a.user_name, 'date', a.created_at,
          'isDeleted', a.type = 'expense_deleted',
          'isUpdated', a.type = 'expense_updated'
        ) ORDER BY a.created_at DESC, a.id DESC
      ), '[]'::jsonb) AS value
      FROM public.activities a
      WHERE a.group_id IS NULL
        AND a.type IN ('expense_updated', 'expense_deleted')
        AND (
          a.target_id IN (SELECT e.id FROM shared_expenses e)
          OR (a.type = 'expense_deleted'
            AND a.metadata -> 'participantIds' ? app_user_id::text
            AND a.metadata -> 'participantIds' ? p_friend_id::text)
        )
    )
    SELECT jsonb_build_object(
      'friend', jsonb_build_object(
        'id', f.id, 'name', f.name, 'email', f.email, 'phone', f.phone,
        'avatar', f.avatar, 'pushToken', f.push_token, 'isActive', f.is_active,
        'createdAt', f.created_at, 'balance', b.value
      ),
      'expenses', ep.value,
      'groupExpenses', gep.value,
      'settlements', sp.value,
      'groupSettlements', gsp.value,
      'activities', ap.value
    )
    FROM friend_profile f
    CROSS JOIN normalized_balance b
    CROSS JOIN expense_projection ep
    CROSS JOIN group_expense_projection gep
    CROSS JOIN settlement_projection sp
    CROSS JOIN group_settlement_projection gsp
    CROSS JOIN activity_projection ap
  );
END;
$function$;

-- Groups home: the transfer_impacts term is gone.
CREATE OR REPLACE FUNCTION public.get_groups_home_summaries()
 RETURNS TABLE(id uuid, name text, description text, image_url text, created_at timestamp with time zone, updated_at timestamp with time zone, your_balance numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  app_user_id uuid;
BEGIN
  SELECT u.id INTO app_user_id
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
  LIMIT 1;

  IF app_user_id IS NULL THEN RETURN; END IF;

  RETURN QUERY
  WITH user_groups AS (
    SELECT g.id, g.name, g.description, g.image_url, g.created_at, g.updated_at
    FROM public.groups g
    JOIN public.group_members member ON member.group_id = g.id
    WHERE member.user_id = app_user_id
      AND g.deleted_at IS NULL
  ),
  group_expenses AS (
    SELECT e.id, e.group_id, e.amount, e.paid_by
    FROM public.expenses e
    JOIN user_groups group_row ON group_row.id = e.group_id
    WHERE e.deleted_at IS NULL
  ),
  expense_impacts AS (
    SELECT e.group_id, e.amount AS impact_amount
    FROM group_expenses e
    WHERE e.paid_by = app_user_id
    UNION ALL
    SELECT e.group_id, -split.amount AS impact_amount
    FROM group_expenses e
    JOIN public.expense_splits split ON split.expense_id = e.id
    WHERE split.user_id = app_user_id
  ),
  settlement_impacts AS (
    SELECT settlement.group_id,
      CASE WHEN settlement.from_user_id = app_user_id THEN settlement.amount ELSE -settlement.amount END AS impact_amount
    FROM public.settlements settlement
    JOIN user_groups group_row ON group_row.id = settlement.group_id
    WHERE settlement.from_user_id = app_user_id OR settlement.to_user_id = app_user_id
  ),
  all_impacts AS (
    SELECT group_id, impact_amount FROM expense_impacts
    UNION ALL SELECT group_id, impact_amount FROM settlement_impacts
  ),
  balances AS (
    SELECT group_id, SUM(impact_amount) AS computed_balance
    FROM all_impacts
    GROUP BY group_id
  ),
  cancellation_nets AS (
    SELECT cancellation.group_id,
      SUM(CASE WHEN cancellation.is_reversal THEN -1 ELSE 1 END
        * CASE WHEN operation.actor_user_id = app_user_id
          THEN cancellation.signed_group_balance_delta
          ELSE -cancellation.signed_group_balance_delta END) AS net
    FROM public.settlement_cancellations cancellation
    JOIN public.settlement_operations operation ON operation.id = cancellation.operation_id
    JOIN user_groups group_row ON group_row.id = cancellation.group_id
    WHERE operation.actor_user_id = app_user_id
       OR operation.friend_user_id = app_user_id
    GROUP BY cancellation.group_id
  ),
  cancelled_balances AS (
    SELECT
      balances.group_id,
      balances.computed_balance + COALESCE(nets.net, 0) AS computed_balance
    FROM balances
    LEFT JOIN cancellation_nets nets ON nets.group_id = balances.group_id
  )
  SELECT group_row.id, group_row.name, group_row.description, group_row.image_url,
    group_row.created_at, group_row.updated_at,
    CASE WHEN ABS(COALESCE(balance.computed_balance, 0)) < 0.01 THEN 0
      ELSE COALESCE(balance.computed_balance, 0) END AS your_balance
  FROM user_groups group_row
  LEFT JOIN cancelled_balances balance ON balance.group_id = group_row.id
  ORDER BY group_row.updated_at DESC;
END;
$function$;

-- Friend operations: first payment no longer excludes converted legs.
CREATE OR REPLACE FUNCTION public.get_friend_settlement_operations(p_friend_id uuid)
 RETURNS TABLE(operation_id uuid, status text, created_at timestamp with time zone, reversed_at timestamp with time zone, requested_payment_amount numeric, currency text, actor_user_id uuid, friend_user_id uuid, original_date timestamp with time zone, original_from_user_id uuid, original_to_user_id uuid, cancellations jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE app_user_id UUID;
BEGIN
  SELECT u.id INTO app_user_id FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid()) LIMIT 1;
  IF app_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.friendships f WHERE f.status = 'accepted'
      AND ((f.user_id = app_user_id AND f.friend_id = p_friend_id)
        OR (f.user_id = p_friend_id AND f.friend_id = app_user_id))
  ) THEN RETURN; END IF;

  RETURN QUERY
  SELECT o.id, o.status, o.created_at, o.reversed_at,
    o.requested_payment_amount, o.currency, o.actor_user_id, o.friend_user_id,
    COALESCE(first_payment.date, o.created_at), first_payment.from_user_id,
    first_payment.to_user_id,
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'operationId', c.operation_id, 'groupId', c.group_id,
        'amount', c.amount, 'signedGroupBalanceDelta', c.signed_group_balance_delta, 'currency', c.currency, 'note', c.note,
        'isReversal', c.is_reversal, 'createdAt', c.created_at)
        ORDER BY c.created_at, c.id)
      FROM public.settlement_cancellations c
      WHERE c.operation_id = o.id), '[]'::jsonb)
  FROM public.settlement_operations o
  LEFT JOIN LATERAL (
    SELECT s.date, s.from_user_id, s.to_user_id
    FROM public.settlements s
    WHERE s.operation_id = o.id
      AND s.created_at < COALESCE(o.reversed_at, 'infinity'::timestamptz)
    ORDER BY s.created_at, s.id LIMIT 1
  ) first_payment ON true
  WHERE (o.actor_user_id = app_user_id AND o.friend_user_id = p_friend_id)
     OR (o.actor_user_id = p_friend_id AND o.friend_user_id = app_user_id)
  ORDER BY COALESCE(first_payment.date, o.created_at) DESC, o.id DESC;
END;
$function$;

-- Group operations: no converted-leg exclusion, no transfer fallback for from/to, no transfer match in the WHERE.
CREATE OR REPLACE FUNCTION public.get_group_settlement_operations(p_group_id uuid)
 RETURNS TABLE(operation_id uuid, status text, created_at timestamp with time zone, reversed_at timestamp with time zone, currency text, group_id uuid, local_payment_amount numeric, local_date timestamp with time zone, local_from_user_id uuid, local_to_user_id uuid, cancellations jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE app_user_id UUID;
BEGIN
  SELECT u.id INTO app_user_id FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid()) LIMIT 1;
  IF app_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.group_members m
    WHERE m.group_id = p_group_id AND m.user_id = app_user_id
  ) THEN RETURN; END IF;

  RETURN QUERY
  SELECT o.id, o.status, o.created_at, o.reversed_at, o.currency,
    p_group_id,
    COALESCE((SELECT SUM(s.amount) FROM public.settlements s
      WHERE s.operation_id = o.id AND s.group_id = p_group_id
        AND s.created_at < COALESCE(o.reversed_at, 'infinity'::timestamptz)), 0),
    COALESCE((SELECT MIN(s.date) FROM public.settlements s
      WHERE s.operation_id = o.id AND s.group_id = p_group_id
        AND s.created_at < COALESCE(o.reversed_at, 'infinity'::timestamptz)), o.created_at),
    (SELECT s.from_user_id FROM public.settlements s
      WHERE s.operation_id = o.id AND s.group_id = p_group_id
        AND s.created_at < COALESCE(o.reversed_at, 'infinity'::timestamptz)
      ORDER BY s.created_at, s.id LIMIT 1),
    (SELECT s.to_user_id FROM public.settlements s
      WHERE s.operation_id = o.id AND s.group_id = p_group_id
        AND s.created_at < COALESCE(o.reversed_at, 'infinity'::timestamptz)
      ORDER BY s.created_at, s.id LIMIT 1),
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'operationId', c.operation_id, 'groupId', c.group_id,
        'amount', c.amount, 'signedGroupBalanceDelta', c.signed_group_balance_delta, 'currency', c.currency, 'note', c.note,
        'isReversal', c.is_reversal, 'createdAt', c.created_at)
        ORDER BY c.created_at, c.id)
      FROM public.settlement_cancellations c
      WHERE c.operation_id = o.id AND c.group_id = p_group_id), '[]'::jsonb)
  FROM public.settlement_operations o
  WHERE o.group_id = p_group_id
     OR EXISTS (SELECT 1 FROM public.settlements local_settlement
       WHERE local_settlement.operation_id = o.id
         AND local_settlement.group_id = p_group_id)
     OR EXISTS (SELECT 1 FROM public.settlement_cancellations c
       WHERE c.operation_id = o.id AND c.group_id = p_group_id);
END;
$function$;

-- Friend home: the transfer_deltas CTE and its group/direct adjustments are gone.
CREATE OR REPLACE FUNCTION public.get_friend_home_relationships()
 RETURNS TABLE(id uuid, name text, email text, phone text, avatar text, push_token text, is_active boolean, created_at timestamp with time zone, balance numeric, recent_expenses jsonb, relationship jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  app_user_id UUID;
BEGIN
  SELECT u.id INTO app_user_id
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
  LIMIT 1;

  IF app_user_id IS NULL THEN RETURN; END IF;

  RETURN QUERY
  WITH home_rows AS (
    SELECT * FROM public.get_friend_home_relationships_legacy()
  ),
  cancellation_nets AS (
    SELECT
      CASE WHEN operation.actor_user_id = app_user_id
        THEN operation.friend_user_id ELSE operation.actor_user_id END AS friend_id,
      cancellation.group_id,
      cancellation.currency,
      SUM(CASE WHEN cancellation.is_reversal THEN -1 ELSE 1 END
        * CASE WHEN operation.actor_user_id = app_user_id
          THEN cancellation.signed_group_balance_delta
          ELSE -cancellation.signed_group_balance_delta END) AS net
    FROM public.settlement_cancellations cancellation
    JOIN public.settlement_operations operation
      ON operation.id = cancellation.operation_id
    WHERE operation.actor_user_id = app_user_id
       OR operation.friend_user_id = app_user_id
    GROUP BY 1, 2, 3
  ),
  adjusted_group_items AS (
    SELECT
      home.id AS friend_id,
      item,
      (item ->> 'amount')::numeric AS amount,
      COALESCE(cnet.net, 0) AS cancellation_net
    FROM home_rows home
    CROSS JOIN LATERAL jsonb_array_elements(
      COALESCE(home.relationship -> 'groupBalances', '[]'::jsonb)
    ) item
    LEFT JOIN cancellation_nets cnet
      ON cnet.friend_id = home.id
     AND cnet.group_id = NULLIF(item ->> 'groupId', '')::uuid
     AND cnet.currency = item ->> 'currency'
  ),
  cancelled_group_items AS (
    SELECT
      friend_id,
      item,
      amount + cancellation_net AS amount,
      -cancellation_net AS removed
    FROM adjusted_group_items
  ),
  adjusted_direct AS (
    SELECT
      home.id AS friend_id,
      COALESCE((home.relationship ->> 'directBalance')::numeric, 0)
        + COALESCE((
          SELECT SUM(removed)
          FROM cancelled_group_items cancelled
          WHERE cancelled.friend_id = home.id
            AND cancelled.item ->> 'currency' = home.relationship ->> 'directCurrency'
        ), 0) AS direct_balance
    FROM home_rows home
  ),
  adjusted_groups AS (
    SELECT
      friend_id,
      jsonb_agg(jsonb_build_object(
        'groupId', item ->> 'groupId',
        'groupName', item ->> 'groupName',
        'currency', item ->> 'currency',
        'amount', CASE WHEN ABS(amount) < 0.01 THEN 0 ELSE ROUND(amount, 2) END,
        'direction', CASE
          WHEN amount > 0.01 THEN 'you_are_owed'
          WHEN amount < -0.01 THEN 'you_owe'
          ELSE 'settled'
        END,
        'lastActivityAt', item -> 'lastActivityAt'
      ) ORDER BY item ->> 'groupName', item ->> 'currency') AS group_balances
    FROM cancelled_group_items
    GROUP BY friend_id
  ),
  adjusted_relationship AS (
    SELECT
      home.*,
      direct.direct_balance,
      COALESCE(groups.group_balances, '[]'::jsonb) AS group_balances,
      home.relationship -> 'totalsByCurrency' AS totals_by_currency,
      (
        SELECT jsonb_build_object(
          'currency', total ->> 'currency',
          'amount', (total ->> 'amount')::numeric,
          'direction', total ->> 'direction'
        )
        FROM jsonb_array_elements(
          COALESCE(home.relationship -> 'totalsByCurrency', '[]'::jsonb)
        ) total
        WHERE ABS((total ->> 'amount')::numeric) >= 0.01
        LIMIT 1
      ) AS settleable_total
    FROM home_rows home
    JOIN adjusted_direct direct ON direct.friend_id = home.id
    LEFT JOIN adjusted_groups groups ON groups.friend_id = home.id
  )
  SELECT
    adjusted.id,
    adjusted.name,
    adjusted.email,
    adjusted.phone,
    adjusted.avatar,
    adjusted.push_token,
    adjusted.is_active,
    adjusted.created_at,
    CASE
      WHEN jsonb_array_length(adjusted.totals_by_currency) = 1
        THEN (adjusted.totals_by_currency -> 0 ->> 'amount')::numeric
      ELSE adjusted.balance
    END AS balance,
    adjusted.recent_expenses,
    jsonb_build_object(
      'directBalance', CASE WHEN ABS(adjusted.direct_balance) < 0.01 THEN 0 ELSE ROUND(adjusted.direct_balance, 2) END,
      'directCurrency', adjusted.relationship -> 'directCurrency',
      'groupBalances', adjusted.group_balances,
      'activity', adjusted.relationship -> 'activity',
      'totalsByCurrency', adjusted.totals_by_currency,
      'settleableTotal', adjusted.settleable_total
    ) AS relationship
  FROM adjusted_relationship adjusted
  ORDER BY adjusted.name;
END;
$function$;

-- COMPAT for app <= v1.0.31 (Step 2 drops it): those versions call this inside
-- the page load and treat a failure as a page failure, so the function stays
-- with the same signature, row type and grants but always returns no rows.
CREATE OR REPLACE FUNCTION public.get_friend_scope_transfers(p_friend_id uuid)
 RETURNS TABLE(id uuid, operation_id uuid, group_id uuid, from_user_id uuid, to_user_id uuid, currency text, signed_group_balance_delta numeric, note text, is_reversal boolean, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
BEGIN
  RETURN;
END;
$function$;

-- COMPAT for app <= v1.0.31 (Step 2 drops it): those versions call this inside
-- the page load and treat a failure as a page failure, so the function stays
-- with the same signature, row type and grants but always returns no rows.
CREATE OR REPLACE FUNCTION public.get_group_scope_transfers(p_group_id uuid)
 RETURNS TABLE(id uuid, operation_id uuid, group_id uuid, from_user_id uuid, to_user_id uuid, currency text, signed_group_balance_delta numeric, note text, is_reversal boolean, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
BEGIN
  RETURN;
END;
$function$;

-- Transfer validation and lock triggers: no writes can reach the table now.
DROP TRIGGER IF EXISTS validate_settlement_scope_transfer ON public.settlement_scope_transfers;
DROP TRIGGER IF EXISTS serialize_settlement_balance_write ON public.settlement_scope_transfers;
DROP FUNCTION IF EXISTS public.validate_settlement_scope_transfer();

-- Make the table read-only for every API role. anon and authenticated already
-- hold nothing (20260818160000 revoked all; RLS is enabled with no policy);
-- service_role held full DML and loses it. The owner (postgres) is unchanged.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.settlement_scope_transfers
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE public.settlement_scope_transfers IS
  'RETIRED (ADR-0004; scope transfers removed 2026-12-09). Read-only and empty in production. Dropped in Step 2 together with settlements.backfilled_transfer_id.';
COMMENT ON COLUMN public.settlements.backfilled_transfer_id IS
  'RETIRED: no code reads or writes it. Dropped in Step 2.';

-- Grants are unchanged (CREATE OR REPLACE preserves them); restated for the
-- compatibility functions so their intent is explicit.
REVOKE ALL ON FUNCTION public.get_friend_scope_transfers(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_friend_scope_transfers(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.get_group_scope_transfers(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_group_scope_transfers(UUID) TO authenticated;
