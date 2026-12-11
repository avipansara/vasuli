-- Activity card expense details: caller-relative amounts and visibility.
-- All fixtures roll back.
-- psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/activity_expense_details_regressions.sql
BEGIN;
CREATE TEMP TABLE _aed_ids (
  payer uuid, friend uuid, member uuid, outsider uuid, group_id uuid,
  group_expense uuid, direct_expense uuid, deleted_expense uuid, unrelated_expense uuid
) ON COMMIT DROP;
INSERT INTO _aed_ids VALUES (
  'a1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002',
  'a1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000004',
  'a2000000-0000-0000-0000-000000000001',
  'a3000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000002',
  'a3000000-0000-0000-0000-000000000003', 'a3000000-0000-0000-0000-000000000004'
);

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous)
SELECT id, 'authenticated', 'authenticated', email, '2026-01-01', '2026-01-01', false, false
  FROM _aed_ids,
       LATERAL (VALUES (payer, 'aed-payer@example.invalid'), (friend, 'aed-friend@example.invalid'),
                       (member, 'aed-member@example.invalid'), (outsider, 'aed-outsider@example.invalid')) v(id, email);
INSERT INTO public.users (id, name, auth_user_id, created_at)
SELECT id, name, id, '2026-01-01'
  FROM _aed_ids,
       LATERAL (VALUES (payer, 'Avi'), (friend, 'Priya'), (member, 'Rahul'), (outsider, 'Zed')) v(id, name);

INSERT INTO public.groups (id, name, created_at, updated_at)
SELECT group_id, 'Goa Trip', '2026-01-01', '2026-01-01' FROM _aed_ids;
INSERT INTO public.group_members (id, group_id, user_id, role, joined_at)
SELECT gen_random_uuid(), group_id, id, 'member', '2026-01-01'
  FROM _aed_ids, LATERAL (VALUES (payer), (friend), (member)) v(id);

-- Group expense: payer paid 30, payer owes 10 and friend owes 20.
INSERT INTO public.expenses (id, group_id, description, amount, currency, paid_by, created_by, category, date)
SELECT group_expense, group_id, 'Dosa', 30, 'USD', payer, payer, 'Food', '2026-12-01' FROM _aed_ids;
INSERT INTO public.expense_splits (id, expense_id, user_id, amount, split_type)
SELECT gen_random_uuid(), group_expense, payer, 10, 'equal' FROM _aed_ids
UNION ALL SELECT gen_random_uuid(), group_expense, friend, 20, 'equal' FROM _aed_ids;

-- Direct expense: friend paid 19, split evenly with payer.
INSERT INTO public.expenses (id, description, amount, currency, paid_by, created_by, image_url, notes, date)
SELECT direct_expense, 'Uber', 19, 'USD', friend, friend, 'receipts/uber.jpg', 'airport run', '2026-12-02' FROM _aed_ids;
INSERT INTO public.expense_splits (id, expense_id, user_id, amount, split_type)
SELECT gen_random_uuid(), direct_expense, payer, 9.5, 'equal' FROM _aed_ids
UNION ALL SELECT gen_random_uuid(), direct_expense, friend, 9.5, 'equal' FROM _aed_ids;

-- Soft-deleted group expense.
INSERT INTO public.expenses (id, group_id, description, amount, currency, paid_by, created_by, date, deleted_at, deleted_by)
SELECT deleted_expense, group_id, 'Movie tickets', 30, 'USD', friend, friend, '2026-12-03', '2026-12-04', friend FROM _aed_ids;
INSERT INTO public.expense_splits (id, expense_id, user_id, amount, split_type)
SELECT gen_random_uuid(), deleted_expense, friend, 15, 'equal' FROM _aed_ids
UNION ALL SELECT gen_random_uuid(), deleted_expense, member, 15, 'equal' FROM _aed_ids;

-- Expense the payer has no part in.
INSERT INTO public.expenses (id, description, amount, currency, paid_by, created_by, date)
SELECT unrelated_expense, 'Private', 50, 'USD', outsider, outsider, '2026-12-05' FROM _aed_ids;
INSERT INTO public.expense_splits (id, expense_id, user_id, amount, split_type)
SELECT gen_random_uuid(), unrelated_expense, outsider, 50, 'equal' FROM _aed_ids;

GRANT SELECT ON _aed_ids TO authenticated;
SET LOCAL ROLE authenticated;

-- Payer: lent on the group expense, owes on the direct one, sees the deleted one.
SELECT set_config('request.jwt.claims', json_build_object('sub', payer::text, 'role', 'authenticated')::text, true) FROM _aed_ids;
DO $$
DECLARE f _aed_ids%ROWTYPE; r record; n integer;
BEGIN
  SELECT * INTO f FROM _aed_ids;
  SELECT count(*) INTO n FROM public.get_activity_expense_details(
    ARRAY[f.group_expense, f.direct_expense, f.deleted_expense, f.unrelated_expense, f.group_expense]);
  IF n <> 3 THEN RAISE EXCEPTION 'payer: expected 3 visible expenses (deduplicated, unrelated hidden), got %', n; END IF;

  SELECT * INTO STRICT r FROM public.get_activity_expense_details(ARRAY[f.group_expense]);
  IF r.viewer_net IS DISTINCT FROM 20::numeric OR NOT r.viewer_involved OR r.split_count <> 2
     OR r.other_participant_names IS DISTINCT FROM ARRAY['Priya'] OR r.other_participant_count <> 1
     OR r.other_participant_ids IS DISTINCT FROM ARRAY[f.friend]
     OR r.payer_name IS DISTINCT FROM 'Avi' OR r.category IS DISTINCT FROM 'Food'
     OR r.total_amount IS DISTINCT FROM 30::numeric OR r.has_receipt OR r.has_notes OR r.is_deleted THEN
    RAISE EXCEPTION 'payer: group expense details wrong: %', row_to_json(r);
  END IF;

  SELECT * INTO STRICT r FROM public.get_activity_expense_details(ARRAY[f.direct_expense]);
  IF r.viewer_net IS DISTINCT FROM -9.5::numeric OR NOT r.viewer_involved OR r.payer_name IS DISTINCT FROM 'Priya'
     OR NOT r.has_receipt OR NOT r.has_notes OR r.other_participant_names IS DISTINCT FROM ARRAY['Priya'] THEN
    RAISE EXCEPTION 'payer: direct expense details wrong: %', row_to_json(r);
  END IF;

  SELECT * INTO STRICT r FROM public.get_activity_expense_details(ARRAY[f.deleted_expense]);
  IF NOT r.is_deleted OR r.viewer_involved OR r.viewer_net IS DISTINCT FROM 0::numeric
     OR r.other_participant_names IS DISTINCT FROM ARRAY['Priya', 'Rahul'] OR r.other_participant_count <> 2
     OR r.other_participant_ids IS DISTINCT FROM ARRAY[f.friend, f.member] THEN
    RAISE EXCEPTION 'payer: deleted group expense details wrong: %', row_to_json(r);
  END IF;
END $$;

-- Group member without a split: sees group expenses, is not involved, cannot see direct ones.
SELECT set_config('request.jwt.claims', json_build_object('sub', member::text, 'role', 'authenticated')::text, true) FROM _aed_ids;
DO $$
DECLARE f _aed_ids%ROWTYPE; r record;
BEGIN
  SELECT * INTO f FROM _aed_ids;
  SELECT * INTO STRICT r FROM public.get_activity_expense_details(ARRAY[f.group_expense]);
  IF r.viewer_involved OR r.viewer_net IS DISTINCT FROM 0::numeric
     OR r.other_participant_names IS DISTINCT FROM ARRAY['Avi', 'Priya']
     OR r.other_participant_ids IS DISTINCT FROM ARRAY[f.payer, f.friend] THEN
    RAISE EXCEPTION 'member: group expense details wrong: %', row_to_json(r);
  END IF;
  IF EXISTS (SELECT 1 FROM public.get_activity_expense_details(ARRAY[f.direct_expense])) THEN
    RAISE EXCEPTION 'member: direct expense leaked to a group member';
  END IF;
END $$;

-- Outsider: nothing from the group or the direct expense.
SELECT set_config('request.jwt.claims', json_build_object('sub', outsider::text, 'role', 'authenticated')::text, true) FROM _aed_ids;
DO $$
DECLARE f _aed_ids%ROWTYPE;
BEGIN
  SELECT * INTO f FROM _aed_ids;
  IF EXISTS (SELECT 1 FROM public.get_activity_expense_details(
       ARRAY[f.group_expense, f.direct_expense, f.deleted_expense])) THEN
    RAISE EXCEPTION 'outsider: received expense details';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.get_activity_expense_details(ARRAY[f.unrelated_expense])) THEN
    RAISE EXCEPTION 'outsider: cannot read their own expense';
  END IF;
  IF EXISTS (SELECT 1 FROM public.get_activity_expense_details(NULL)) THEN
    RAISE EXCEPTION 'NULL id list returned rows';
  END IF;
END $$;

-- Signed-out callers cannot execute the function.
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
BEGIN
  PERFORM public.get_activity_expense_details(ARRAY[]::uuid[]);
  RAISE EXCEPTION 'anon was able to execute get_activity_expense_details';
EXCEPTION WHEN insufficient_privilege THEN
  NULL;
END $$;
ROLLBACK;
