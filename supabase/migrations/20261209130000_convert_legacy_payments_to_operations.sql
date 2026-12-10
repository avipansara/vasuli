-- Convert every legacy payment (public.settlements.operation_id IS NULL) into
-- its own settlement operation, so all payments share one read/delete path and
-- older payments become deletable through reverse_settlement_operation.
--
-- Product decision 2026-12-09 (see ADR-0004 amendment). Production had 39 such
-- rows (20 direct, 19 group-scoped, one currency, all amounts > 0, no
-- commitment_id).
--
-- Values written for each converted payment (one operation per settlement row):
--   actor_user_id / friend_user_id = settlement.from_user_id / to_user_id.
--       The payer is the actor, so the reversal's cash effect is positive for
--       the actor (actor_expected_after = expected_balance + amount) and the
--       client's operation readers see the same from/to as the payment row.
--   group_id / mode = settlement.group_id, 'group' when set, else
--       'all_balances' (the table constraint ties the two together). `mode`
--       is a write-time label for the commit RPC only; no read RPC or client
--       code derives user-facing copy from it. Payments are labelled from the
--       payment row (direction, amount) and from settlement_cancellations
--       (none exist for converted rows), so a converted partial direct payment
--       is a plain payment, never "settled all balances".
--   currency = settlement.currency.
--   requested_payment_amount = settlement.amount (> 0, raised if not).
--   created_at = settlement.created_at, so activity dates and ordering do not
--       move. status = 'committed'. reversed_at NULL. request_fingerprint NULL
--       (the idempotency check treats NULL as "no fingerprint").
--   payment_intent_id = fresh gen_random_uuid(); no client holds it, so it can
--       never be replayed.
--   expected_balance = the actor-oriented relationship balance (direct plus all
--       shared groups, the same formula reverse_settlement_operation compares
--       against) computed from today's expenses and only the pair's settlement
--       rows strictly BEFORE this payment, ordered by (created_at, id). The
--       true pre-payment balance of 2026 was never recorded; this is its
--       best reconstruction: "the balance just before this payment if no
--       expense had changed since". It is the only value anything reads after
--       commit: reverse_settlement_operation requires the balance the caller
--       sends to equal expected_balance + amount, so a converted payment is
--       deletable exactly while the pair's balance equals the balance right
--       after that payment, newest payment first, the same chain native
--       operations follow. Any later payment (legacy, native, or its reversal
--       leftovers) or expense change makes the older payment stale, which is
--       the existing "later activity" protection. commit_settlement_operation
--       only compares expected_balance at commit time and never revalidates
--       stored rows.
--
-- Balances do not change: every balance reader sums settlements rows without
-- looking at operation_id, and the conversion adds no settlement or
-- cancellation rows and edits no amounts.
--
-- Triggers:
--   * settlements BEFORE UPDATE serialize_settlement_balance_write only takes
--     the pair's advisory locks. It is left enabled.
--   * settlement_operations BEFORE INSERT set_settlement_operation_fingerprint
--     only fills a NULL fingerprint from a session setting the migration does
--     not set. Left enabled.
--   * settlement_operations AFTER INSERT enqueue_settlement_created would queue
--     a "settlement_created" push for every converted payment whose
--     requested_payment_amount > 0. It is bypassed narrowly, without disabling
--     any trigger: each operation is inserted with requested_payment_amount = 0
--     (the trigger returns early) and then UPDATEd to the real amount. There is
--     no UPDATE trigger on settlement_operations. The alternatives
--     (ALTER TABLE ... DISABLE TRIGGER, session_replication_role = replica)
--     take an ACCESS EXCLUSIVE lock or also switch off foreign-key enforcement.
--     The regression test fails if any push event or outbox row appears.
--   * No activity/notification rows come from settlements triggers (none exist).
--
-- Idempotent: only rows with operation_id IS NULL are touched; a second run converts nothing. A row that
-- cannot be converted (amount <= 0, payer = payee) aborts the migration.
--
-- Note: settlement_operations.group_id is ON DELETE RESTRICT while
-- settlements.group_id cascades, so a hard DELETE of a group that has
-- converted group payments is now blocked like it already is for native group
-- payments. Groups are soft-deleted by the app.

CREATE OR REPLACE FUNCTION private.legacy_payment_balance_before(
  p_actor_user_id UUID,
  p_friend_user_id UUID,
  p_currency TEXT,
  p_cutoff_created_at TIMESTAMPTZ,
  p_cutoff_id UUID
)
RETURNS NUMERIC
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  -- Same four terms as the stale-balance guard in reverse_settlement_operation
  -- (actor-oriented: positive means the friend owes the actor), with the two
  -- settlement terms limited to rows strictly before the cutoff.
  SELECT COALESCE((SELECT SUM(CASE
    WHEN e.paid_by = p_actor_user_id THEN COALESCE(friend_split.amount, 0)
    WHEN e.paid_by = p_friend_user_id THEN -COALESCE(current_split.amount, 0)
    ELSE 0 END)
    FROM public.expenses e
    LEFT JOIN public.expense_splits current_split ON current_split.expense_id = e.id
      AND current_split.user_id = p_actor_user_id
      AND (current_split.amount > 0 OR e.paid_by = p_actor_user_id)
    LEFT JOIN public.expense_splits friend_split ON friend_split.expense_id = e.id
      AND friend_split.user_id = p_friend_user_id
      AND (friend_split.amount > 0 OR e.paid_by = p_friend_user_id)
    WHERE e.deleted_at IS NULL AND e.group_id IS NULL AND e.currency = p_currency
      AND (COALESCE(current_split.amount, 0) > 0 OR e.paid_by = p_actor_user_id)
      AND (COALESCE(friend_split.amount, 0) > 0 OR e.paid_by = p_friend_user_id)), 0)
  + COALESCE((SELECT SUM(CASE WHEN s.from_user_id = p_actor_user_id
      THEN s.amount ELSE -s.amount END) FROM public.settlements s
    WHERE s.group_id IS NULL AND s.currency = p_currency
      AND (s.created_at, s.id) < (p_cutoff_created_at, p_cutoff_id)
      AND ((s.from_user_id = p_actor_user_id AND s.to_user_id = p_friend_user_id)
        OR (s.from_user_id = p_friend_user_id AND s.to_user_id = p_actor_user_id))), 0)
  + COALESCE((SELECT SUM(CASE
      WHEN e.paid_by = p_actor_user_id THEN COALESCE(friend_split.amount, 0)
      WHEN e.paid_by = p_friend_user_id THEN -COALESCE(current_split.amount, 0)
      ELSE 0 END)
    FROM public.expenses e
    JOIN public.group_members actor_member ON actor_member.group_id = e.group_id
      AND actor_member.user_id = p_actor_user_id
    JOIN public.group_members friend_member ON friend_member.group_id = e.group_id
      AND friend_member.user_id = p_friend_user_id
    LEFT JOIN public.expense_splits friend_split ON friend_split.expense_id = e.id
      AND friend_split.user_id = p_friend_user_id
    LEFT JOIN public.expense_splits current_split ON current_split.expense_id = e.id
      AND current_split.user_id = p_actor_user_id
    WHERE e.deleted_at IS NULL AND e.currency = p_currency
      AND e.paid_by IN (p_actor_user_id, p_friend_user_id)), 0)
  + COALESCE((SELECT SUM(CASE WHEN s.from_user_id = p_friend_user_id THEN -s.amount
      WHEN s.to_user_id = p_friend_user_id THEN s.amount ELSE 0 END)
    FROM public.settlements s
    JOIN public.group_members actor_member ON actor_member.group_id = s.group_id
      AND actor_member.user_id = p_actor_user_id
    JOIN public.group_members friend_member ON friend_member.group_id = s.group_id
      AND friend_member.user_id = p_friend_user_id
    WHERE s.currency = p_currency
      AND (s.created_at, s.id) < (p_cutoff_created_at, p_cutoff_id)
      AND ((s.from_user_id = p_actor_user_id AND s.to_user_id = p_friend_user_id)
        OR (s.from_user_id = p_friend_user_id AND s.to_user_id = p_actor_user_id))), 0);
$$;

CREATE OR REPLACE FUNCTION private.convert_legacy_payments_to_operations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  payment RECORD;
  v_operation_id UUID;
  converted_count INTEGER := 0;
BEGIN
  -- Oldest first, matching the cutoff ordering used for expected_balance.
  FOR payment IN
    SELECT s.id, s.group_id, s.from_user_id, s.to_user_id, s.amount, s.currency, s.created_at
    FROM public.settlements s
    WHERE s.operation_id IS NULL
    ORDER BY s.created_at, s.id
    FOR UPDATE
  LOOP
    IF payment.amount IS NULL OR payment.amount <= 0 THEN
      RAISE EXCEPTION 'LEGACY_PAYMENT_AMOUNT_INVALID: settlement %', payment.id;
    END IF;
    PERFORM private.settlement_pair_write_lock(payment.from_user_id, payment.to_user_id);

    -- Inserted with a zero amount so enqueue_settlement_created (AFTER INSERT,
    -- skips amounts <= 0) queues no push; the real amount is set right after.
    INSERT INTO public.settlement_operations (
      actor_user_id, friend_user_id, group_id, mode, currency,
      expected_balance, requested_payment_amount, payment_intent_id,
      status, created_at)
    VALUES (
      payment.from_user_id, payment.to_user_id, payment.group_id,
      CASE WHEN payment.group_id IS NULL THEN 'all_balances' ELSE 'group' END,
      payment.currency,
      ROUND(private.legacy_payment_balance_before(
        payment.from_user_id, payment.to_user_id, payment.currency,
        payment.created_at, payment.id), 2),
      0, gen_random_uuid(), 'committed', payment.created_at)
    RETURNING id INTO v_operation_id;

    UPDATE public.settlement_operations
    SET requested_payment_amount = payment.amount
    WHERE id = v_operation_id;

    UPDATE public.settlements SET operation_id = v_operation_id WHERE id = payment.id;
    converted_count := converted_count + 1;
  END LOOP;
  RETURN converted_count;
END;
$$;

REVOKE ALL ON FUNCTION private.legacy_payment_balance_before(UUID, UUID, TEXT, TIMESTAMPTZ, UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.convert_legacy_payments_to_operations()
  FROM PUBLIC, anon, authenticated;

SELECT private.convert_legacy_payments_to_operations();
