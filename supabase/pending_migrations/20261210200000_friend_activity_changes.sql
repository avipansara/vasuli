-- Friend page: what each edit changed.
--
-- Edit events on the friend page now say what changed ("Amount $20.00 ->
-- $24.50", "Was Dinner") like the Activity tab. The activity rows this read
-- model already selects store that list in `metadata -> 'changes'`; it is
-- returned as `changes` next to each event. No new joins or rows: only the
-- small change list (amounts, old and new names, changed fields) is added,
-- and participant ids in the same metadata stay out of the payload.
--
-- The function is unchanged otherwise (from 20261209140000_remove_scope_transfers).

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
          'isUpdated', a.type = 'expense_updated',
          -- What an edit changed; null for deletions and for edits logged before changes were recorded.
          'changes', CASE WHEN jsonb_typeof(a.metadata -> 'changes') = 'array' THEN a.metadata -> 'changes' END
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
