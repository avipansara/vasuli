-- Atomic expense writes.
--
-- create_expense and update_expense write an expense and its splits in one
-- transaction and check on the server that the splits add up to the amount,
-- to the cent. Before this, the app inserted the expense, then the splits (or
-- deleted and re-inserted them) as separate requests, so a failure in between
-- left an expense with no or partial splits.
--
-- Both functions are SECURITY INVOKER: the existing RLS policies on expenses
-- and expense_splits (including the private.can_split_with split guard) still
-- decide who may write what. The direct table grants stay in place for older
-- app builds.
--
-- Errors are raised with the code as the whole message (EXPENSE_*).
--
-- update_expense only checks the split sum when the amount or the splits
-- change, so legacy expenses whose splits are off by a few cents can still
-- have their description, notes, category or date edited.

-- Validates a JSON array of {userId, amount, splitType, percentage} splits and
-- returns the sum of the split amounts. Touches no tables.
CREATE OR REPLACE FUNCTION private.expense_splits_total(p_splits jsonb)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  split jsonb;
  split_amount numeric;
  split_percentage numeric;
  total numeric := 0;
  seen uuid[] := ARRAY[]::uuid[];
  split_user uuid;
BEGIN
  IF p_splits IS NULL OR jsonb_typeof(p_splits) <> 'array' OR jsonb_array_length(p_splits) = 0 THEN
    RAISE EXCEPTION 'EXPENSE_SPLITS_REQUIRED';
  END IF;

  FOR split IN SELECT value FROM jsonb_array_elements(p_splits) LOOP
    IF jsonb_typeof(split) <> 'object'
       OR jsonb_typeof(split -> 'userId') IS DISTINCT FROM 'string'
       OR (split ->> 'userId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR jsonb_typeof(split -> 'amount') IS DISTINCT FROM 'number'
       OR jsonb_typeof(split -> 'splitType') IS DISTINCT FROM 'string'
       OR (split ->> 'splitType') NOT IN ('equal', 'exact', 'percentage')
       OR jsonb_typeof(COALESCE(split -> 'percentage', 'null'::jsonb)) NOT IN ('null', 'number') THEN
      RAISE EXCEPTION 'EXPENSE_SPLIT_INVALID';
    END IF;

    split_amount := (split ->> 'amount')::numeric;
    IF split_amount < 0 OR split_amount <> round(split_amount, 2) OR split_amount >= 100000000 THEN
      RAISE EXCEPTION 'EXPENSE_SPLIT_INVALID';
    END IF;

    split_percentage := (split ->> 'percentage')::numeric;
    IF split_percentage IS NOT NULL AND (split_percentage < 0 OR split_percentage > 100) THEN
      RAISE EXCEPTION 'EXPENSE_SPLIT_INVALID';
    END IF;

    split_user := (split ->> 'userId')::uuid;
    IF split_user = ANY (seen) THEN
      RAISE EXCEPTION 'EXPENSE_SPLIT_DUPLICATE_USER';
    END IF;
    seen := seen || split_user;
    total := total + split_amount;
  END LOOP;

  RETURN total;
END;
$$;

REVOKE ALL ON FUNCTION private.expense_splits_total(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.expense_splits_total(jsonb) TO authenticated;

-- An expense amount: a JSON number, positive, at most 2 decimals, and within
-- numeric(10,2). Returns NULL when invalid.
CREATE OR REPLACE FUNCTION private.expense_amount_from_json(p_amount jsonb)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_amount) = 'number'
      AND (p_amount #>> '{}')::numeric > 0
      AND (p_amount #>> '{}')::numeric = round((p_amount #>> '{}')::numeric, 2)
      AND (p_amount #>> '{}')::numeric < 100000000
    THEN (p_amount #>> '{}')::numeric
  END
$$;

REVOKE ALL ON FUNCTION private.expense_amount_from_json(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.expense_amount_from_json(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_expense(p_expense jsonb, p_splits jsonb)
RETURNS public.expenses
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  app_user_id uuid;
  expense_amount numeric;
  splits_total numeric;
  created public.expenses;
BEGIN
  SELECT u.id INTO app_user_id
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
  LIMIT 1;
  IF app_user_id IS NULL THEN RAISE EXCEPTION 'EXPENSE_UNAUTHENTICATED'; END IF;

  p_expense := COALESCE(p_expense, '{}'::jsonb);
  IF jsonb_typeof(p_expense) <> 'object' THEN p_expense := '{}'::jsonb; END IF;

  IF NULLIF(btrim(p_expense ->> 'description'), '') IS NULL THEN
    RAISE EXCEPTION 'EXPENSE_DESCRIPTION_REQUIRED';
  END IF;

  expense_amount := private.expense_amount_from_json(p_expense -> 'amount');
  IF expense_amount IS NULL THEN RAISE EXCEPTION 'EXPENSE_AMOUNT_INVALID'; END IF;

  IF (p_expense ->> 'currency') IS NULL OR (p_expense ->> 'currency') NOT IN ('USD', 'GBP', 'INR') THEN
    RAISE EXCEPTION 'EXPENSE_CURRENCY_UNSUPPORTED';
  END IF;

  splits_total := private.expense_splits_total(p_splits);
  IF splits_total <> expense_amount THEN RAISE EXCEPTION 'EXPENSE_SPLIT_SUM_MISMATCH'; END IF;

  INSERT INTO public.expenses (
    group_id, description, amount, currency, paid_by, created_by,
    category, date, image_url, notes, created_at, updated_at
  )
  VALUES (
    (p_expense ->> 'groupId')::uuid,
    p_expense ->> 'description',
    expense_amount,
    p_expense ->> 'currency',
    (p_expense ->> 'paidBy')::uuid,
    COALESCE((p_expense ->> 'createdBy')::uuid, app_user_id),
    p_expense ->> 'category',
    (p_expense ->> 'date')::timestamptz,
    p_expense ->> 'imageUrl',
    p_expense ->> 'notes',
    now(),
    now()
  )
  RETURNING * INTO created;

  -- One statement, so the new-expense push trigger sees every split at once.
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type, percentage)
  SELECT created.id,
         (s.value ->> 'userId')::uuid,
         (s.value ->> 'amount')::numeric,
         s.value ->> 'splitType',
         round((s.value ->> 'percentage')::numeric, 2)
  FROM jsonb_array_elements(p_splits) WITH ORDINALITY AS s(value, position)
  ORDER BY s.position;

  RETURN created;
END;
$$;

REVOKE ALL ON FUNCTION public.create_expense(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_expense(jsonb, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_expense(
  p_expense_id uuid,
  p_changes jsonb,
  p_splits jsonb DEFAULT NULL
)
RETURNS public.expenses
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  app_user_id uuid;
  current_row public.expenses;
  updated public.expenses;
  new_amount numeric;
  splits_total numeric;
  stored_total numeric;
  stored_count integer;
BEGIN
  SELECT u.id INTO app_user_id
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
  LIMIT 1;
  IF app_user_id IS NULL THEN RAISE EXCEPTION 'EXPENSE_UNAUTHENTICATED'; END IF;

  p_changes := COALESCE(p_changes, '{}'::jsonb);
  IF jsonb_typeof(p_changes) <> 'object' THEN p_changes := '{}'::jsonb; END IF;

  -- RLS applies both the SELECT and the UPDATE policy to FOR UPDATE, so this
  -- finds only live rows the caller may edit.
  SELECT * INTO current_row
  FROM public.expenses e
  WHERE e.id = p_expense_id AND e.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXPENSE_NOT_FOUND'; END IF;

  IF p_changes ? 'description' AND NULLIF(btrim(p_changes ->> 'description'), '') IS NULL THEN
    RAISE EXCEPTION 'EXPENSE_DESCRIPTION_REQUIRED';
  END IF;

  new_amount := current_row.amount;
  IF p_changes ? 'amount' THEN
    new_amount := private.expense_amount_from_json(p_changes -> 'amount');
    IF new_amount IS NULL THEN RAISE EXCEPTION 'EXPENSE_AMOUNT_INVALID'; END IF;
  END IF;

  IF p_changes ? 'currency'
     AND ((p_changes ->> 'currency') IS NULL OR (p_changes ->> 'currency') NOT IN ('USD', 'GBP', 'INR')) THEN
    RAISE EXCEPTION 'EXPENSE_CURRENCY_UNSUPPORTED';
  END IF;

  IF p_splits IS NOT NULL THEN
    splits_total := private.expense_splits_total(p_splits);
    IF splits_total <> new_amount THEN RAISE EXCEPTION 'EXPENSE_SPLIT_SUM_MISMATCH'; END IF;
  ELSIF p_changes ? 'amount' THEN
    SELECT COALESCE(sum(s.amount), 0) INTO stored_total
    FROM public.expense_splits s WHERE s.expense_id = p_expense_id;
    IF stored_total <> new_amount THEN RAISE EXCEPTION 'EXPENSE_SPLIT_SUM_MISMATCH'; END IF;
  END IF;

  UPDATE public.expenses e SET
    description = CASE WHEN p_changes ? 'description' THEN p_changes ->> 'description' ELSE e.description END,
    amount = new_amount,
    currency = CASE WHEN p_changes ? 'currency' THEN p_changes ->> 'currency' ELSE e.currency END,
    paid_by = CASE WHEN p_changes ? 'paidBy' THEN (p_changes ->> 'paidBy')::uuid ELSE e.paid_by END,
    category = CASE WHEN p_changes ? 'category' THEN p_changes ->> 'category' ELSE e.category END,
    date = CASE WHEN p_changes ? 'date' THEN (p_changes ->> 'date')::timestamptz ELSE e.date END,
    effective_date = CASE WHEN p_changes ? 'effectiveDate' THEN (p_changes ->> 'effectiveDate')::date ELSE e.effective_date END,
    image_url = CASE WHEN p_changes ? 'imageUrl' THEN p_changes ->> 'imageUrl' ELSE e.image_url END,
    notes = CASE WHEN p_changes ? 'notes' THEN p_changes ->> 'notes' ELSE e.notes END,
    updated_at = now()
  WHERE e.id = p_expense_id
  RETURNING * INTO updated;
  IF NOT FOUND THEN RAISE EXCEPTION 'EXPENSE_NOT_FOUND'; END IF;

  IF p_splits IS NOT NULL THEN
    DELETE FROM public.expense_splits s WHERE s.expense_id = p_expense_id;

    INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type, percentage)
    SELECT p_expense_id,
           (s.value ->> 'userId')::uuid,
           (s.value ->> 'amount')::numeric,
           s.value ->> 'splitType',
           round((s.value ->> 'percentage')::numeric, 2)
    FROM jsonb_array_elements(p_splits) WITH ORDINALITY AS s(value, position)
    ORDER BY s.position;
  END IF;

  -- Check what is stored, not only what was sent: a split the caller could
  -- not see (and so could not delete) must not survive next to the new ones.
  IF p_splits IS NOT NULL OR p_changes ? 'amount' THEN
    SELECT COALESCE(sum(s.amount), 0), count(*) INTO stored_total, stored_count
    FROM public.expense_splits s WHERE s.expense_id = p_expense_id;
    IF stored_total <> updated.amount
       OR (p_splits IS NOT NULL AND stored_count <> jsonb_array_length(p_splits)) THEN
      RAISE EXCEPTION 'EXPENSE_SPLIT_SUM_MISMATCH';
    END IF;
  END IF;

  RETURN updated;
END;
$$;

REVOKE ALL ON FUNCTION public.update_expense(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_expense(uuid, jsonb, jsonb) TO authenticated;
