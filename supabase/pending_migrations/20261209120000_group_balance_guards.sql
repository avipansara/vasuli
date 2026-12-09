-- Server-enforced outstanding-balance rule for group deletion and member
-- removal.
--
-- Before this migration the app downloaded a group's whole ledger and ran the
-- check client-side, and a group admin (or the member themself) could skip it
-- by writing groups / group_members directly through PostgREST.
--
-- Design:
-- - `private.compute_group_pair_totals(uuid)` holds the pair-total computation
--   that used to live inline in `public.get_group_pair_totals` (body copied
--   verbatim from 20260906060000). The RPC now keeps only its membership check
--   and delegates, so its signature, output and auth behavior are unchanged
--   and the guards below share the same single balance formula.
-- - A pair is settled when it has no row or |group_amount| < 0.01 (the rule
--   the RPC and the client already use). Every pair and currency counts.
-- - Group delete is a soft delete (`groups.deleted_at`), so the guard fires on
--   the NULL -> NOT NULL transition of `deleted_at`; restore is untouched. A
--   hard DELETE of a not-yet-soft-deleted group is guarded too.
-- - Member removal is guarded on `group_members` BEFORE DELETE. When the row
--   goes away because its group is being hard-deleted (cascade) the group row
--   is already gone, so the member guard stands aside and the group guard has
--   already decided.
-- - Both guards apply only to end-user sessions, i.e. when the session role
--   (the `role` GUC PostgREST sets from the JWT) is authenticated or anon.
--   Trusted sessions (postgres, service_role; e.g. the e2e fixture purge
--   scripts that hard-delete unsettled groups) are not blocked. SECURITY
--   DEFINER RPCs called by an end user keep that role, so they are guarded.
-- - Errors: SQLSTATE P0001 with a stable message the client maps:
--   GROUP_HAS_OUTSTANDING_BALANCES, GROUP_MEMBER_HAS_OUTSTANDING_BALANCES.

CREATE OR REPLACE FUNCTION private.compute_group_pair_totals(p_group_id UUID)
RETURNS TABLE (
  user_a UUID,
  user_b UUID,
  currency TEXT,
  group_amount NUMERIC,
  direct_amount NUMERIC,
  from_user_id UUID,
  to_user_id UUID,
  amount NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  RETURN QUERY
  WITH members AS (
    SELECT member.user_id AS id FROM public.group_members member
    WHERE member.group_id = p_group_id
  ),
  pairs AS (
    SELECT m1.id AS a, m2.id AS b
    FROM members m1 JOIN members m2 ON m1.id < m2.id
  ),
  currencies AS (
    SELECT DISTINCT e.currency FROM public.expenses e
    WHERE e.deleted_at IS NULL AND e.currency IS NOT NULL
      AND (e.group_id = p_group_id OR e.group_id IS NULL)
    UNION
    SELECT DISTINCT s.currency FROM public.settlements s
    WHERE s.group_id = p_group_id OR s.group_id IS NULL
    UNION
    SELECT DISTINCT t.currency FROM public.settlement_scope_transfers t
    WHERE t.group_id = p_group_id
    UNION
    SELECT DISTINCT c.currency FROM public.settlement_cancellations c
    WHERE c.group_id = p_group_id
  ),
  components AS (
    SELECT
      pair.a AS a,
      pair.b AS b,
      curr.currency AS currency,
      COALESCE((
        SELECT SUM(CASE
            WHEN e.paid_by = pair.a THEN COALESCE(friend_split.amount, 0)
            WHEN e.paid_by = pair.b THEN -COALESCE(viewer_split.amount, 0)
            ELSE 0 END)
        FROM public.expenses e
        LEFT JOIN public.expense_splits friend_split
          ON friend_split.expense_id = e.id AND friend_split.user_id = pair.b
        LEFT JOIN public.expense_splits viewer_split
          ON viewer_split.expense_id = e.id AND viewer_split.user_id = pair.a
        WHERE e.deleted_at IS NULL
          AND e.group_id = p_group_id
          AND e.currency = curr.currency
          AND e.paid_by IN (pair.a, pair.b)
      ), 0) AS gexp,
      COALESCE((
        SELECT SUM(CASE
            WHEN s.from_user_id = pair.b THEN -s.amount
            WHEN s.to_user_id = pair.b THEN s.amount
            ELSE 0 END)
        FROM public.settlements s
        WHERE s.group_id = p_group_id
          AND s.currency = curr.currency
          AND ((s.from_user_id = pair.a AND s.to_user_id = pair.b)
            OR (s.from_user_id = pair.b AND s.to_user_id = pair.a))
      ), 0) AS gsettle,
      COALESCE((
        SELECT SUM(CASE
            WHEN t.from_user_id = pair.b THEN -t.signed_group_balance_delta
            WHEN t.to_user_id = pair.b THEN t.signed_group_balance_delta
            ELSE 0 END)
        FROM public.settlement_scope_transfers t
        WHERE t.group_id = p_group_id
          AND t.currency = curr.currency
          AND NOT t.is_reversal
          AND ((t.from_user_id = pair.a AND t.to_user_id = pair.b)
            OR (t.from_user_id = pair.b AND t.to_user_id = pair.a))
          AND NOT EXISTS (
            SELECT 1
            FROM public.settlements converted
            JOIN public.settlement_scope_transfers converted_transfer
              ON converted_transfer.id = converted.backfilled_transfer_id
            WHERE converted_transfer.operation_id = t.operation_id
              AND NOT converted_transfer.is_reversal
          )
      ), 0) AS gtrans,
      COALESCE((
        SELECT SUM(CASE WHEN c.is_reversal THEN -1 ELSE 1 END
          * CASE WHEN o.actor_user_id = pair.a
            THEN c.signed_group_balance_delta ELSE -c.signed_group_balance_delta END)
        FROM public.settlement_cancellations c
        JOIN public.settlement_operations o ON o.id = c.operation_id
        WHERE c.group_id = p_group_id
          AND c.currency = curr.currency
          AND EXISTS (
            SELECT 1 FROM public.settlement_operations o
            WHERE o.id = c.operation_id
              AND ((o.actor_user_id = pair.a AND o.friend_user_id = pair.b)
                OR (o.actor_user_id = pair.b AND o.friend_user_id = pair.a))
          )
      ), 0) AS gcanc_net,
      COALESCE((
        SELECT SUM(CASE
            WHEN e.paid_by = pair.a THEN COALESCE(friend_split.amount, 0)
            WHEN e.paid_by = pair.b THEN -COALESCE(viewer_split.amount, 0)
            ELSE 0 END)
        FROM public.expenses e
        LEFT JOIN public.expense_splits friend_split
          ON friend_split.expense_id = e.id AND friend_split.user_id = pair.b
        LEFT JOIN public.expense_splits viewer_split
          ON viewer_split.expense_id = e.id AND viewer_split.user_id = pair.a
        WHERE e.deleted_at IS NULL
          AND e.group_id IS NULL
          AND e.currency = curr.currency
          AND e.paid_by IN (pair.a, pair.b)
          AND (COALESCE(viewer_split.amount, 0) > 0 OR e.paid_by = pair.a)
          AND (COALESCE(friend_split.amount, 0) > 0 OR e.paid_by = pair.b)
      ), 0) AS dexp,
      COALESCE((
        SELECT SUM(CASE
            WHEN s.from_user_id = pair.a THEN s.amount
            ELSE -s.amount END)
        FROM public.settlements s
        WHERE s.group_id IS NULL
          AND s.currency = curr.currency
          AND ((s.from_user_id = pair.a AND s.to_user_id = pair.b)
            OR (s.from_user_id = pair.b AND s.to_user_id = pair.a))
      ), 0) AS dsettle,
      COALESCE((
        SELECT -SUM((CASE WHEN c.is_reversal THEN -1 ELSE 1 END)
          * CASE WHEN o.actor_user_id = pair.a
            THEN c.signed_group_balance_delta ELSE -c.signed_group_balance_delta END)
        FROM public.settlement_cancellations c
        JOIN public.settlement_operations o ON o.id = c.operation_id
        WHERE c.currency = curr.currency
          AND ((o.actor_user_id = pair.a AND o.friend_user_id = pair.b)
            OR (o.actor_user_id = pair.b AND o.friend_user_id = pair.a))
      ), 0) AS dcanc_leg
    FROM pairs pair
    CROSS JOIN currencies curr
  ),
  netted AS (
    SELECT
      comp.a AS a,
      comp.b AS b,
      comp.currency AS currency,
      ((comp.gexp + comp.gsettle + comp.gtrans) + comp.gcanc_net) AS group_net,
      (comp.dexp + comp.dsettle + comp.dcanc_leg) AS direct_net,
      ((comp.gexp + comp.gsettle + comp.gtrans) + comp.gcanc_net
        + comp.dexp + comp.dsettle + comp.dcanc_leg) AS net,
      (ABS(comp.gexp) + ABS(comp.gsettle) + ABS(comp.gtrans) + ABS(comp.gcanc_net)
        + ABS(comp.dexp) + ABS(comp.dsettle)) AS flow
    FROM components comp
  )
  SELECT
    netted.a AS user_a,
    netted.b AS user_b,
    netted.currency AS currency,
    CASE WHEN ABS(netted.group_net) < 0.01 THEN 0 ELSE ROUND(netted.group_net, 2) END AS group_amount,
    CASE WHEN ABS(netted.direct_net) < 0.01 THEN 0 ELSE ROUND(netted.direct_net, 2) END AS direct_amount,
    CASE WHEN netted.net < 0 THEN netted.a ELSE netted.b END AS from_user_id,
    CASE WHEN netted.net < 0 THEN netted.b ELSE netted.a END AS to_user_id,
    CASE WHEN ABS(netted.net) < 0.01 THEN 0 ELSE ROUND(ABS(netted.net), 2) END AS amount
  FROM netted
  WHERE ABS(netted.net) >= 0.01 OR netted.flow > 0;
END;
$$;

REVOKE ALL ON FUNCTION private.compute_group_pair_totals(UUID) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_group_pair_totals(p_group_id UUID)
RETURNS TABLE (
  user_a UUID,
  user_b UUID,
  currency TEXT,
  group_amount NUMERIC,
  direct_amount NUMERIC,
  from_user_id UUID,
  to_user_id UUID,
  amount NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  app_user_id UUID;
BEGIN
  SELECT u.id INTO app_user_id
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
  LIMIT 1;

  IF app_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.group_members member
    WHERE member.group_id = p_group_id
      AND member.user_id = app_user_id
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT t.user_a, t.user_b, t.currency, t.group_amount, t.direct_amount,
         t.from_user_id, t.to_user_id, t.amount
  FROM private.compute_group_pair_totals(p_group_id) t;
END;
$$;

REVOKE ALL ON FUNCTION public.get_group_pair_totals(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_group_pair_totals(UUID) TO authenticated;

-- Guard: raise unless every pair (or every pair involving p_user_id) is
-- settled in every currency.
CREATE OR REPLACE FUNCTION private.assert_group_balances_settled(
  p_group_id UUID,
  p_user_id UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  locked_user UUID;
BEGIN
  -- Serialize with concurrent settlement / expense writes that lock the same
  -- users (same ordered per-user advisory locks as
  -- public.serialize_settlement_balance_write).
  FOR locked_user IN
    SELECT member.user_id
    FROM public.group_members member
    WHERE member.group_id = p_group_id
    ORDER BY member.user_id
  LOOP
    PERFORM private.settlement_user_write_lock(locked_user);
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM private.compute_group_pair_totals(p_group_id) t
    WHERE ABS(t.group_amount) >= 0.01
      AND (p_user_id IS NULL OR t.user_a = p_user_id OR t.user_b = p_user_id)
  ) THEN
    IF p_user_id IS NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'GROUP_HAS_OUTSTANDING_BALANCES',
        DETAIL = 'Settle all balances before deleting this group.';
    ELSE
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'GROUP_MEMBER_HAS_OUTSTANDING_BALANCES',
        DETAIL = 'Settle this member''s group balances before removing them.';
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.assert_group_balances_settled(UUID, UUID) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_end_user_session()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $$
  SELECT COALESCE(current_setting('role', true), 'none') IN ('authenticated', 'anon');
$$;

REVOKE ALL ON FUNCTION private.is_end_user_session() FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.guard_group_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF private.is_end_user_session() THEN
    PERFORM private.assert_group_balances_settled(OLD.id);
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.guard_group_member_removal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
  -- Cascade from a hard group delete: the group row is already gone and
  -- guard_group_delete decided.
  IF private.is_end_user_session()
     AND EXISTS (SELECT 1 FROM public.groups g WHERE g.id = OLD.group_id) THEN
    PERFORM private.assert_group_balances_settled(OLD.group_id, OLD.user_id);
  END IF;
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_group_delete() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.guard_group_member_removal() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_group_soft_delete ON public.groups;
CREATE TRIGGER guard_group_soft_delete
BEFORE UPDATE OF deleted_at ON public.groups
FOR EACH ROW
WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION private.guard_group_delete();

DROP TRIGGER IF EXISTS guard_group_hard_delete ON public.groups;
CREATE TRIGGER guard_group_hard_delete
BEFORE DELETE ON public.groups
FOR EACH ROW
WHEN (OLD.deleted_at IS NULL)
EXECUTE FUNCTION private.guard_group_delete();

-- Named to sort after serialize_settlement_balance_write so the user locks
-- are taken before the balance is read.
DROP TRIGGER IF EXISTS zz_guard_group_member_removal ON public.group_members;
CREATE TRIGGER zz_guard_group_member_removal
BEFORE DELETE ON public.group_members
FOR EACH ROW EXECUTE FUNCTION private.guard_group_member_removal();
