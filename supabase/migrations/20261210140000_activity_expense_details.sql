-- Activity card details for expenses.
--
-- The Activity feed (`get_user_activities`) returns one cached description and
-- the total for each row. Cards also need the caller's side of the expense:
-- who paid, how many people share it, and whether the caller lent or owes.
-- This read model returns those fields for a page of expense ids so the feed
-- RPC keeps its existing shape.
--
-- Values describe the expense as it is now (including soft-deleted expenses),
-- and only for expenses the caller can see: they paid, they have a split, or
-- they belong to the expense's group.

CREATE OR REPLACE FUNCTION public.get_activity_expense_details(p_expense_ids uuid[])
RETURNS TABLE (
  expense_id              uuid,
  paid_by                 uuid,
  payer_name              text,
  total_amount            numeric,
  currency                text,
  category                text,
  has_receipt             boolean,
  has_notes               boolean,
  split_count             integer,
  other_participant_names text[],
  other_participant_count integer,
  viewer_net              numeric,
  viewer_involved         boolean,
  is_deleted              boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  WITH viewer AS (
    SELECT u.id
      FROM public.users u
     WHERE u.auth_user_id = (SELECT auth.uid())
     LIMIT 1
  ),
  -- One page of the feed is 20 rows; cap the request so it stays a page read.
  requested AS (
    SELECT DISTINCT requested_id
      FROM unnest(COALESCE(p_expense_ids, ARRAY[]::uuid[])) WITH ORDINALITY AS r(requested_id, ord)
     WHERE r.ord <= 100
  ),
  visible AS (
    SELECT e.*, v.id AS viewer_id
      FROM requested r
      JOIN public.expenses e ON e.id = r.requested_id
      CROSS JOIN viewer v
     WHERE e.paid_by = v.id
        OR EXISTS (
             SELECT 1 FROM public.expense_splits es
              WHERE es.expense_id = e.id AND es.user_id = v.id
           )
        OR (
             e.group_id IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM public.group_members gm
                WHERE gm.group_id = e.group_id AND gm.user_id = v.id
             )
           )
  )
  SELECT
    x.id,
    x.paid_by,
    payer.name,
    x.amount,
    x.currency,
    NULLIF(btrim(x.category), ''),
    COALESCE(btrim(x.image_url), '') <> '',
    COALESCE(btrim(x.notes), '') <> '',
    COALESCE(splits.split_count, 0),
    COALESCE(people.other_names, ARRAY[]::text[]),
    COALESCE(people.other_count, 0),
    CASE
      WHEN x.paid_by = x.viewer_id THEN COALESCE(splits.others_total, 0)
      ELSE -COALESCE(splits.viewer_share, 0)
    END,
    x.paid_by = x.viewer_id OR splits.viewer_share IS NOT NULL,
    x.deleted_at IS NOT NULL
  FROM visible x
  LEFT JOIN public.users payer ON payer.id = x.paid_by
  LEFT JOIN LATERAL (
    SELECT
      count(DISTINCT es.user_id)::integer                          AS split_count,
      sum(es.amount) FILTER (WHERE es.user_id <> x.paid_by)        AS others_total,
      sum(es.amount) FILTER (WHERE es.user_id = x.viewer_id)       AS viewer_share
      FROM public.expense_splits es
     WHERE es.expense_id = x.id
  ) splits ON true
  -- Everyone on the expense other than the caller: split members plus the payer.
  LEFT JOIN LATERAL (
    SELECT
      (array_agg(COALESCE(u.name, 'Someone') ORDER BY u.name NULLS LAST, p.user_id))[1:3] AS other_names,
      count(*)::integer AS other_count
      FROM (
        SELECT es.user_id FROM public.expense_splits es WHERE es.expense_id = x.id
        UNION
        SELECT x.paid_by
      ) p
      LEFT JOIN public.users u ON u.id = p.user_id
     WHERE p.user_id <> x.viewer_id
  ) people ON true;
$$;

REVOKE ALL ON FUNCTION public.get_activity_expense_details(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_activity_expense_details(uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_activity_expense_details(uuid[]) TO authenticated;
