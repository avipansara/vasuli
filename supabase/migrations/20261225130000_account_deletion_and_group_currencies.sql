-- Account deletion and Groups home balances. Safe to run more than once.
--
-- 1. delete_account_data counted deleted expenses and ignored balance
--    cancellations, so settled people were refused with
--    ACCOUNT_HAS_OUTSTANDING_BALANCES.
-- 2. get_groups_home_summaries added different currencies together. It now also
--    returns `balances`, one entry per outstanding currency. `your_balance`
--    keeps its old meaning because apps up to 1.0.33 read it.

CREATE OR REPLACE FUNCTION public.delete_account_data(
  target_auth_user_id uuid,
  target_email text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  app_user_id uuid;
  app_email text;
  member_group_ids uuid[];
  outstanding_balance_count integer;
BEGIN
  SELECT id, email
  INTO app_user_id, app_email
  FROM public.users
  WHERE auth_user_id = target_auth_user_id
     OR (
       target_email IS NOT NULL
       AND lower(btrim(email)) = lower(btrim(target_email))
     )
  ORDER BY (auth_user_id = target_auth_user_id) DESC
  LIMIT 1
  FOR UPDATE;

  IF app_user_id IS NULL THEN
    RAISE EXCEPTION 'Account profile not found';
  END IF;

  app_email := COALESCE(app_email, target_email);

  -- Account deletion is rare, so briefly serialize writes to the financial
  -- and membership tables. This prevents a new expense or settlement from
  -- being created between the balance check and anonymization.
  LOCK TABLE public.expenses, public.expense_splits, public.settlements,
    public.group_members, public.friendships, public.invitations,
    public.recurring_expense_rules
    IN SHARE ROW EXCLUSIVE MODE;

  -- Account deletion must not strand an unsettled debt. Calculate the
  -- deleting user's net balance independently for every group/currency pair
  -- (and for ungrouped expenses) so currencies are never mixed together.
  WITH balance_entries AS (
    SELECT e.group_id, e.currency, e.amount AS balance
    FROM public.expenses e
    WHERE e.paid_by = app_user_id AND e.deleted_at IS NULL
    UNION ALL
    SELECT e.group_id, e.currency, -es.amount AS balance
    FROM public.expenses e
    JOIN public.expense_splits es ON es.expense_id = e.id
    WHERE es.user_id = app_user_id AND e.deleted_at IS NULL
    UNION ALL
    SELECT s.group_id, s.currency, s.amount AS balance
    FROM public.settlements s
    WHERE s.from_user_id = app_user_id
    UNION ALL
    SELECT s.group_id, s.currency, -s.amount AS balance
    FROM public.settlements s
    WHERE s.to_user_id = app_user_id
    UNION ALL
    -- A cancellation clears a group balance against the direct one, so it
    -- moves the direct balance the other way.
    SELECT leg.group_id, c.currency, leg.direction
      * CASE WHEN c.is_reversal THEN -1 ELSE 1 END
      * CASE WHEN o.actor_user_id = app_user_id THEN 1 ELSE -1 END
      * c.signed_group_balance_delta AS balance
    FROM public.settlement_cancellations c
    JOIN public.settlement_operations o ON o.id = c.operation_id
    CROSS JOIN LATERAL (VALUES (c.group_id, 1), (NULL::uuid, -1)) AS leg(group_id, direction)
    WHERE app_user_id IN (o.actor_user_id, o.friend_user_id)
  ), grouped_balances AS (
    SELECT group_id, currency, SUM(balance) AS balance
    FROM balance_entries
    GROUP BY group_id, currency
  )
  SELECT COUNT(*)
  INTO outstanding_balance_count
  FROM grouped_balances
  WHERE ABS(balance) >= 0.01;

  IF outstanding_balance_count > 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'ACCOUNT_HAS_OUTSTANDING_BALANCES',
      DETAIL = 'Settle all balances before deleting this account.';
  END IF;

  -- Stop all future owned recurring expense rules.
  UPDATE public.recurring_expense_rules
  SET status = 'stopped',
      next_due_on = NULL,
      updated_at = now()
  WHERE owner_id = app_user_id
    AND status IN ('active', 'paused');

  DELETE FROM public.activities
  WHERE user_id = app_user_id;

  DELETE FROM public.friendships
  WHERE user_id = app_user_id
     OR friend_id = app_user_id;

  DELETE FROM public.invitations
  WHERE inviter_id = app_user_id
     OR (
       app_email IS NOT NULL
       AND lower(invitee_email) = lower(app_email)
     );

  SELECT COALESCE(array_agg(group_id), '{}')
  INTO member_group_ids
  FROM public.group_members
  WHERE user_id = app_user_id;

  DELETE FROM public.group_members
  WHERE user_id = app_user_id;

  -- Preserve remaining groups by ensuring every group still has an admin.
  UPDATE public.group_members member
  SET role = 'admin'
  WHERE member.group_id = ANY(member_group_ids)
    AND member.role <> 'admin'
    AND NOT EXISTS (
      SELECT 1
      FROM public.group_members admin_member
      WHERE admin_member.group_id = member.group_id
        AND admin_member.role = 'admin'
    )
    AND member.id = (
      SELECT replacement.id
      FROM public.group_members replacement
      WHERE replacement.group_id = member.group_id
      ORDER BY replacement.joined_at, replacement.id
      LIMIT 1
    );

  -- Keep shared expenses/splits/settlements for the other participants, but
  -- remove the account's personal identity. The auth linkage is cleared when
  -- the Edge Function deletes the corresponding auth.users row.
  UPDATE public.users
  SET name = 'Deleted User',
      email = NULL,
      phone = NULL,
      avatar = NULL,
      push_token = NULL,
      is_active = FALSE
  WHERE id = app_user_id;
END;
$$;

-- The return type changes, so the function has to be dropped first.
DROP FUNCTION IF EXISTS public.get_groups_home_summaries();
CREATE FUNCTION public.get_groups_home_summaries()
 RETURNS TABLE(id uuid, name text, description text, image_url text, created_at timestamp with time zone, updated_at timestamp with time zone, your_balance numeric, balances jsonb)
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
    SELECT e.id, e.group_id, e.currency, e.amount, e.paid_by
    FROM public.expenses e
    JOIN user_groups group_row ON group_row.id = e.group_id
    WHERE e.deleted_at IS NULL
  ),
  impacts AS (
    SELECT e.group_id, e.currency, e.amount
    FROM group_expenses e
    WHERE e.paid_by = app_user_id
    UNION ALL
    SELECT e.group_id, e.currency, -split.amount
    FROM group_expenses e
    JOIN public.expense_splits split ON split.expense_id = e.id
    WHERE split.user_id = app_user_id
    UNION ALL
    SELECT s.group_id, s.currency,
      CASE WHEN s.from_user_id = app_user_id THEN s.amount ELSE -s.amount END
    FROM public.settlements s
    JOIN user_groups group_row ON group_row.id = s.group_id
    WHERE app_user_id IN (s.from_user_id, s.to_user_id)
    UNION ALL
    SELECT c.group_id, c.currency,
      CASE WHEN c.is_reversal THEN -1 ELSE 1 END
        * CASE WHEN o.actor_user_id = app_user_id THEN 1 ELSE -1 END
        * c.signed_group_balance_delta
    FROM public.settlement_cancellations c
    JOIN public.settlement_operations o ON o.id = c.operation_id
    JOIN user_groups group_row ON group_row.id = c.group_id
    WHERE app_user_id IN (o.actor_user_id, o.friend_user_id)
  ),
  currency_balances AS (
    SELECT impact.group_id, impact.currency, SUM(impact.amount) AS amount
    FROM impacts impact
    GROUP BY impact.group_id, impact.currency
  ),
  group_balances AS (
    SELECT cb.group_id, SUM(cb.amount) AS total,
      jsonb_agg(jsonb_build_object('currency', cb.currency, 'amount', ROUND(cb.amount, 2)) ORDER BY cb.currency)
        FILTER (WHERE ABS(cb.amount) >= 0.01) AS by_currency
    FROM currency_balances cb
    GROUP BY cb.group_id
  )
  SELECT group_row.id, group_row.name, group_row.description, group_row.image_url,
    group_row.created_at, group_row.updated_at,
    CASE WHEN ABS(COALESCE(balance.total, 0)) < 0.01 THEN 0 ELSE balance.total END,
    COALESCE(balance.by_currency, '[]'::jsonb)
  FROM user_groups group_row
  LEFT JOIN group_balances balance ON balance.group_id = group_row.id
  ORDER BY group_row.updated_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_groups_home_summaries() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_groups_home_summaries() TO authenticated;
