-- Count direct balances in every currency, and return them per currency.
--
-- get_friend_home_relationships_legacy kept a pair's direct balance only when
-- it was in one currency. With direct debts in two currencies, both were left
-- out of totalsByCurrency, so the friend could read as settled while money was
-- owed. Totals now include every direct currency.
--
-- Both functions also return relationship.directBalances, one
-- {currency, amount} per outstanding currency (after balance cancellations in
-- the outer function), so the app can settle one currency at a time.
-- directBalance and directCurrency are unchanged for older app versions.
--
-- Bodies are the live definitions (pg_get_functiondef after every migration
-- through 20261210200000) with only those changes.

CREATE OR REPLACE FUNCTION public.get_friend_home_relationships_legacy()
 RETURNS TABLE(id uuid, name text, email text, phone text, avatar text, push_token text, is_active boolean, created_at timestamp with time zone, balance numeric, recent_expenses jsonb, relationship jsonb)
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
    RETURN;
  END IF;

  RETURN QUERY
  WITH home_rows AS (
    SELECT *
    FROM public.get_friend_home_summaries()
  ),
  accepted_friends AS (
    SELECT DISTINCT CASE
      WHEN f.user_id = app_user_id THEN f.friend_id
      ELSE f.user_id
    END AS friend_id
    FROM public.friendships f
    WHERE f.status = 'accepted'
      AND (f.user_id = app_user_id OR f.friend_id = app_user_id)
  ),
  friend_profiles AS (
    SELECT u.id AS friend_id
    FROM public.users u
    JOIN accepted_friends f ON f.friend_id = u.id
  ),
  direct_expense_impacts AS (
    SELECT
      friend.friend_id,
      e.currency,
      CASE
        WHEN e.paid_by = app_user_id THEN COALESCE(friend_split.amount, 0)
        WHEN e.paid_by = friend.friend_id THEN -COALESCE(current_split.amount, 0)
        ELSE 0
      END AS amount
    FROM friend_profiles friend
    JOIN public.expenses e
      ON e.group_id IS NULL
     AND e.deleted_at IS NULL
    LEFT JOIN public.expense_splits current_split
      ON current_split.expense_id = e.id
     AND current_split.user_id = app_user_id
    LEFT JOIN public.expense_splits friend_split
      ON friend_split.expense_id = e.id
     AND friend_split.user_id = friend.friend_id
    WHERE (current_split.amount > 0 OR e.paid_by = app_user_id)
      AND (friend_split.amount > 0 OR e.paid_by = friend.friend_id)
      AND (e.paid_by = app_user_id OR e.paid_by = friend.friend_id)
  ),
  direct_settlement_impacts AS (
    SELECT
      friend.friend_id,
      s.currency,
      CASE WHEN s.from_user_id = app_user_id THEN s.amount ELSE -s.amount END AS amount
    FROM friend_profiles friend
    JOIN public.settlements s
      ON s.group_id IS NULL
     AND (
       (s.from_user_id = app_user_id AND s.to_user_id = friend.friend_id)
       OR (s.from_user_id = friend.friend_id AND s.to_user_id = app_user_id)
     )
  ),
  direct_impacts AS (
    SELECT * FROM direct_expense_impacts
    UNION ALL
    SELECT * FROM direct_settlement_impacts
  ),
  direct_currency_balances AS (
    SELECT friend_id, currency, SUM(amount) AS amount
    FROM direct_impacts
    GROUP BY friend_id, currency
  ),
  direct_balances AS (
    SELECT
      friend_id,
      CASE WHEN COUNT(*) = 1 THEN SUM(amount) ELSE 0 END AS direct_balance,
      CASE WHEN COUNT(*) = 1 THEN MIN(currency) END AS direct_currency
    FROM direct_currency_balances
    GROUP BY friend_id
  ),
  shared_groups AS (
    SELECT DISTINCT
      current_member.group_id,
      friend.friend_id
    FROM public.group_members current_member
    JOIN public.group_members friend_member
      ON friend_member.group_id = current_member.group_id
    JOIN friend_profiles friend
      ON friend.friend_id = friend_member.user_id
    WHERE current_member.user_id = app_user_id
  ),
  group_impacts AS (
    SELECT e.group_id, e.currency, friend.friend_id AS user_id, -COALESCE(friend_split.amount, 0) AS amount
    FROM friend_profiles friend
    JOIN public.expenses e
      ON e.paid_by = app_user_id
     AND e.deleted_at IS NULL
    JOIN public.group_members friend_member
      ON friend_member.group_id = e.group_id
     AND friend_member.user_id = friend.friend_id
    LEFT JOIN public.expense_splits friend_split
      ON friend_split.expense_id = e.id
     AND friend_split.user_id = friend.friend_id
    WHERE COALESCE(friend_split.amount, 0) > 0

    UNION ALL

    SELECT e.group_id, e.currency, friend.friend_id AS user_id, COALESCE(current_split.amount, 0) AS amount
    FROM friend_profiles friend
    JOIN public.expenses e
      ON e.paid_by = friend.friend_id
     AND e.deleted_at IS NULL
    JOIN public.group_members current_member
      ON current_member.group_id = e.group_id
     AND current_member.user_id = app_user_id
    LEFT JOIN public.expense_splits current_split
      ON current_split.expense_id = e.id
     AND current_split.user_id = app_user_id
    WHERE COALESCE(current_split.amount, 0) > 0

    UNION ALL

    SELECT s.group_id, s.currency, friend.friend_id AS user_id,
      CASE WHEN s.from_user_id = friend.friend_id THEN s.amount ELSE -s.amount END AS amount
    FROM friend_profiles friend
    JOIN public.settlements s
      ON s.group_id IS NOT NULL
     AND ((s.from_user_id = app_user_id AND s.to_user_id = friend.friend_id)
      OR (s.from_user_id = friend.friend_id AND s.to_user_id = app_user_id))
    JOIN public.group_members current_member
      ON current_member.group_id = s.group_id
     AND current_member.user_id = app_user_id
    JOIN public.group_members friend_member
      ON friend_member.group_id = s.group_id
     AND friend_member.user_id = friend.friend_id
  ),
  group_balances AS (
    SELECT group_id, currency, user_id, SUM(amount) AS group_balance
    FROM group_impacts
    GROUP BY group_id, currency, user_id
  ),
  group_activity AS (
    SELECT group_id, currency, MAX(activity_at) AS last_activity_at
    FROM (
      SELECT group_id, currency, COALESCE(updated_at, date) AS activity_at
      FROM public.expenses
      WHERE deleted_at IS NULL AND group_id IS NOT NULL
      UNION ALL
      SELECT s.group_id, s.currency, COALESCE(s.created_at, s.date) AS activity_at
      FROM public.settlements s
      WHERE group_id IS NOT NULL
    ) activity
    GROUP BY group_id, currency
  ),
  friend_group_balances AS (
    SELECT
      shared.friend_id,
      shared.group_id,
      balances.currency,
      -balances.group_balance AS amount,
      groups.name AS group_name,
      activity.last_activity_at
    FROM shared_groups shared
    JOIN group_balances balances
      ON balances.group_id = shared.group_id
     AND balances.user_id = shared.friend_id
    JOIN public.groups groups ON groups.id = shared.group_id
    LEFT JOIN group_activity activity
      ON activity.group_id = balances.group_id
     AND activity.currency = balances.currency
  ),
  group_summary_json AS (
    SELECT
      friend_id,
      jsonb_agg(jsonb_build_object(
        'groupId', group_id,
        'groupName', group_name,
        'currency', currency,
        'amount', CASE WHEN ABS(amount) < 0.01 THEN 0 ELSE ROUND(amount, 2) END,
        'direction', CASE
          WHEN amount > 0.01 THEN 'you_are_owed'
          WHEN amount < -0.01 THEN 'you_owe'
          ELSE 'settled'
        END,
        'lastActivityAt', EXTRACT(EPOCH FROM last_activity_at) * 1000
      ) ORDER BY group_name, currency) AS group_balances
    FROM friend_group_balances
    GROUP BY friend_id
  ),
  group_currency_balances AS (
    SELECT friend_id, currency, SUM(amount) AS amount
    FROM friend_group_balances
    GROUP BY friend_id, currency
  ),
  relationship_totals AS (
    SELECT friend_id, currency, amount
    FROM group_currency_balances

    UNION ALL

    SELECT direct.friend_id, direct.currency, direct.amount
    FROM direct_currency_balances direct
  ),
  totals_by_currency AS (
    SELECT
      friend_id,
      currency,
      SUM(amount) AS amount
    FROM relationship_totals
    GROUP BY friend_id, currency
  ),
  scope_directions AS (
    SELECT friend_id, MIN(SIGN(amount)) AS min_sign, MAX(SIGN(amount)) AS max_sign
    FROM (
      SELECT friend_id, direct_balance AS amount
      FROM direct_balances
      WHERE ABS(direct_balance) >= 0.01
      UNION ALL
      SELECT friend_id, amount
      FROM friend_group_balances
      WHERE ABS(amount) >= 0.01
    ) scopes
    GROUP BY friend_id
  ),
  outstanding_totals AS (
    SELECT friend_id, MIN(currency) AS currency, SUM(amount) AS amount
    FROM totals_by_currency
    WHERE ABS(amount) >= 0.01
    GROUP BY friend_id
    HAVING COUNT(*) = 1
  ),
  relationship_rows AS (
    SELECT
      profiles.friend_id,
      COALESCE(direct.direct_balance, 0) AS direct_balance,
      direct.direct_currency,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'currency', d.currency, 'amount', ROUND(d.amount, 2)
        ) ORDER BY d.currency)
        FROM direct_currency_balances d
        WHERE d.friend_id = profiles.friend_id
          AND ABS(d.amount) >= 0.01
      ), '[]'::jsonb) AS direct_balances,
      COALESCE(groups.group_balances, '[]'::jsonb) AS group_balances,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'currency', totals.currency,
          'amount', CASE WHEN ABS(totals.amount) < 0.01 THEN 0 ELSE ROUND(totals.amount, 2) END,
          'direction', CASE
            WHEN totals.amount > 0.01 THEN 'you_are_owed'
            WHEN totals.amount < -0.01 THEN 'you_owe'
            ELSE 'settled'
          END
        ) ORDER BY totals.currency)
        FROM totals_by_currency totals
        WHERE totals.friend_id = profiles.friend_id
      ), '[]'::jsonb) AS totals_by_currency,
      CASE
        WHEN outstanding.currency IS NOT NULL
         AND (COALESCE(direct.direct_balance, 0) = 0 OR direct.direct_currency = outstanding.currency)
         AND COALESCE(directions.min_sign, 0) = COALESCE(directions.max_sign, 0)
        THEN jsonb_build_object(
          'currency', outstanding.currency,
          'amount', ROUND(outstanding.amount, 2),
          'direction', CASE WHEN outstanding.amount > 0 THEN 'you_are_owed' ELSE 'you_owe' END
        )
      END AS settleable_total
    FROM friend_profiles profiles
    LEFT JOIN direct_balances direct ON direct.friend_id = profiles.friend_id
    LEFT JOIN group_summary_json groups ON groups.friend_id = profiles.friend_id
    LEFT JOIN outstanding_totals outstanding ON outstanding.friend_id = profiles.friend_id
    LEFT JOIN scope_directions directions ON directions.friend_id = profiles.friend_id
  )
  SELECT
    home.id,
    home.name,
    home.email,
    home.phone,
    home.avatar,
    home.push_token,
    home.is_active,
    home.created_at,
    COALESCE(
      (relationship.settleable_total ->> 'amount')::numeric,
      CASE WHEN relationship.direct_currency IS NOT NULL THEN relationship.direct_balance ELSE 0 END
    ) AS balance,
    home.recent_expenses,
    jsonb_build_object(
      'directBalance', relationship.direct_balance,
      'directCurrency', relationship.direct_currency,
      'directBalances', relationship.direct_balances,
      'groupBalances', relationship.group_balances,
      'activity', '[]'::jsonb,
      'totalsByCurrency', relationship.totals_by_currency,
      'settleableTotal', relationship.settleable_total
    ) AS relationship
  FROM home_rows home
  JOIN relationship_rows relationship ON relationship.friend_id = home.id
  ORDER BY home.name;
END;
$function$;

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
  direct_currency_entries AS (
    SELECT home.id AS friend_id, d ->> 'currency' AS currency, (d ->> 'amount')::numeric AS amount
    FROM home_rows home
    CROSS JOIN LATERAL jsonb_array_elements(
      COALESCE(home.relationship -> 'directBalances', '[]'::jsonb)
    ) d
    UNION ALL
    SELECT friend_id, item ->> 'currency', removed
    FROM cancelled_group_items
  ),
  adjusted_direct_currencies AS (
    SELECT friend_id, jsonb_agg(jsonb_build_object(
      'currency', currency, 'amount', ROUND(amount, 2)
    ) ORDER BY currency) AS direct_balances
    FROM (
      SELECT friend_id, currency, SUM(amount) AS amount
      FROM direct_currency_entries
      GROUP BY friend_id, currency
    ) sums
    WHERE ABS(amount) >= 0.01
    GROUP BY friend_id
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
      COALESCE(direct_currencies.direct_balances, '[]'::jsonb) AS direct_balances,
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
    LEFT JOIN adjusted_direct_currencies direct_currencies ON direct_currencies.friend_id = home.id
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
      'directBalances', adjusted.direct_balances,
      'groupBalances', adjusted.group_balances,
      'activity', adjusted.relationship -> 'activity',
      'totalsByCurrency', adjusted.totals_by_currency,
      'settleableTotal', adjusted.settleable_total
    ) AS relationship
  FROM adjusted_relationship adjusted
  ORDER BY adjusted.name;
END;
$function$;
