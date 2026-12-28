-- Close three access holes and fix paying from a group.
--
-- 1. Invitations: accept_friend_invite treats an invitation as the inviter's
--    consent, but either side could rewrite inviter_id. Clients can now change
--    only the status and expiry of an invitation.
-- 2. Groups: any signed-in user could read every group. Now only members can,
--    plus the creator until the group has its first member, because the app
--    creates a group with INSERT ... RETURNING before adding anyone.
-- 3. Group members: a group admin could add anyone, which then exposed that
--    person's profile. Admins can now add only their accepted friends, only the
--    creator can claim a group with no members, and a membership row can't be
--    pointed at another person or group.
-- 4. Settlements: a group payment compared the caller's expected balance, which
--    is the whole pair balance, with that one group's balance. It failed as
--    stale whenever the pair also had a balance elsewhere in that currency.

-- ---------------------------------------------------------------------------
-- 1. Invitations
-- ---------------------------------------------------------------------------

REVOKE UPDATE ON TABLE public.invitations FROM authenticated;
GRANT UPDATE (status, expires_at) ON TABLE public.invitations TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Groups
-- ---------------------------------------------------------------------------

ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION private.set_group_creator()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, private, pg_temp
AS $$
BEGIN
  -- Server roles have no USAGE on schema private; they keep what they pass.
  IF current_user <> 'authenticated' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := private.current_app_user_id()::uuid;
  ELSE
    NEW.created_by := OLD.created_by;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.set_group_creator() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS set_group_creator ON public.groups;
CREATE TRIGGER set_group_creator
BEFORE INSERT OR UPDATE ON public.groups
FOR EACH ROW EXECUTE FUNCTION private.set_group_creator();

-- True for the creator of a group nobody has joined yet.
CREATE OR REPLACE FUNCTION private.can_claim_group(target_group_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.groups g
    WHERE g.id = target_group_id
      AND g.created_by::text = private.current_app_user_id()
  ) AND NOT private.group_has_members(target_group_id::text)
$$;
REVOKE ALL ON FUNCTION private.can_claim_group(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_claim_group(uuid) TO authenticated;

DROP POLICY IF EXISTS "groups_select_member_authenticated" ON public.groups;
CREATE POLICY "groups_select_member_authenticated"
ON public.groups
FOR SELECT
TO authenticated
USING (
  private.is_group_member(id::text)
  -- Read from the row itself: during INSERT ... RETURNING the new row is not
  -- visible to a query yet.
  OR (
    created_by::text = private.current_app_user_id()
    AND NOT private.group_has_members(id::text)
  )
);

-- ---------------------------------------------------------------------------
-- 3. Group members
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.is_accepted_friend(target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE f.status = 'accepted'
      AND (
        (f.friend_id = target_user_id AND private.can_act_as_user(f.user_id::text))
        OR (f.user_id = target_user_id AND private.can_act_as_user(f.friend_id::text))
      )
  )
$$;
REVOKE ALL ON FUNCTION private.is_accepted_friend(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_accepted_friend(uuid) TO authenticated;

DROP POLICY IF EXISTS "group_members_insert_admin_or_self_authenticated" ON public.group_members;
CREATE POLICY "group_members_insert_admin_or_self_authenticated"
ON public.group_members
FOR INSERT
TO authenticated
WITH CHECK (
  (private.is_group_admin(group_id::text) AND private.is_accepted_friend(user_id))
  OR (private.can_act_as_user(user_id::text) AND private.can_claim_group(group_id))
);

REVOKE UPDATE ON TABLE public.group_members FROM authenticated;
GRANT UPDATE (role) ON TABLE public.group_members TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Group payments
-- ---------------------------------------------------------------------------

-- The 20261214090000_settle_gbp_and_inr definition. Only the stale-balance
-- check changed: it now uses the pair balance in both modes, which is also what
-- reverse_settlement_operation expects to find stored.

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
  pair_group_ids UUID[] := '{}'::UUID[];
  pair_balance NUMERIC;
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
  IF p_currency NOT IN ('USD', 'GBP', 'INR') THEN RAISE EXCEPTION 'SETTLEMENT_CURRENCY_UNSUPPORTED'; END IF;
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

    -- Every shared group with activity in this currency, in both modes: the
    -- caller's expected balance is always the whole pair balance.
    SELECT COALESCE(array_agg(group_id ORDER BY group_id), '{}'::UUID[])
    INTO pair_group_ids FROM (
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
    group_ids := CASE WHEN p_mode = 'group' THEN ARRAY[p_group_id] ELSE pair_group_ids END;

    direct_balance := private.settlement_pair_scope_balance(app_user_id, p_friend_id, NULL, p_currency);
    pair_balance := direct_balance + COALESCE((SELECT SUM(private.settlement_pair_scope_balance(
      app_user_id, p_friend_id, g, p_currency)) FROM unnest(pair_group_ids) AS ids(g)), 0);
    IF ROUND(pair_balance * 100)::BIGINT <> expected_cents THEN RAISE EXCEPTION 'SETTLEMENT_STALE_BALANCE'; END IF;
    -- A group payment is limited to, and takes its direction from, that group.
    current_balance := CASE WHEN p_mode = 'group' THEN
      private.settlement_pair_scope_balance(app_user_id, p_friend_id, p_group_id, p_currency)
      ELSE pair_balance END;
    current_cents := ROUND(current_balance * 100)::BIGINT;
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
    pair_balance := direct_balance + COALESCE((SELECT SUM(private.settlement_pair_scope_balance(
      app_user_id, p_friend_id, g, p_currency)) FROM unnest(pair_group_ids) AS ids(g)), 0);
    IF ROUND(pair_balance * 100)::BIGINT <> expected_cents THEN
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
