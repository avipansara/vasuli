-- Table constraints on expense amounts and splits (migration
-- 20270102100000_expense_amount_constraints.sql): direct table writes, which
-- app builds before 1.0.34 use, cannot store an amount that is zero, negative
-- or NaN, a negative split, or two splits for one person on one expense. The
-- writes those builds normally make still work.
--
-- Run with `npm run test:db`. Every fixture is rolled back at the end.
BEGIN;

-- @include supabase/tests/helpers/session.sql

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous) VALUES
  ('ac000000-0000-0000-0000-000000000001','authenticated','authenticated','eac-payer@example.invalid',now(),now(),false,false),
  ('ac000000-0000-0000-0000-000000000002','authenticated','authenticated','eac-friend@example.invalid',now(),now(),false,false);
INSERT INTO public.users (id, name, email, auth_user_id) VALUES
  ('ac000000-0000-0000-0000-000000000001','EAC payer','eac-payer@example.invalid','ac000000-0000-0000-0000-000000000001'),
  ('ac000000-0000-0000-0000-000000000002','EAC friend','eac-friend@example.invalid','ac000000-0000-0000-0000-000000000002');
INSERT INTO public.friendships (user_id, friend_id, status) VALUES
  ('ac000000-0000-0000-0000-000000000001','ac000000-0000-0000-0000-000000000002','accepted');

SELECT pg_temp.act_as('ac000000-0000-0000-0000-000000000001', 'eac-payer@example.invalid');
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  payer  constant uuid := 'ac000000-0000-0000-0000-000000000001';
  friend constant uuid := 'ac000000-0000-0000-0000-000000000002';
  e      constant uuid := 'ac100000-0000-0000-0000-000000000001';
  bad_amount text;
  amount_error constant text :=
    'new row for relation "expenses" violates check constraint "expenses_amount_positive_check"';
  split_error constant text :=
    'new row for relation "expense_splits" violates check constraint "expense_splits_amount_not_negative_check"';
  duplicate_error constant text :=
    'duplicate key value violates unique constraint "expense_splits_expense_id_user_id_key"';
BEGIN
  -- 1. An older build creates an expense, then its splits; one person owes 0.
  INSERT INTO public.expenses (id, description, amount, currency, paid_by, created_by, date)
    VALUES (e, 'EAC dinner', 10, 'USD', payer, payer, now());
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type) VALUES
    (e, payer, 0, 'exact'), (e, friend, 10, 'exact');

  -- 2. It edits by updating the expense, deleting the splits and adding them again.
  UPDATE public.expenses SET amount = 12.50 WHERE id = e;
  DELETE FROM public.expense_splits WHERE expense_id = e;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type) VALUES
    (e, payer, 6.25, 'equal'), (e, friend, 6.25, 'equal');
  IF (SELECT sum(amount) FROM public.expense_splits WHERE expense_id = e) IS DISTINCT FROM 12.50 THEN
    RAISE EXCEPTION 'An older build could not edit its own expense';
  END IF;

  -- 3. Zero, negative and NaN amounts are refused on insert and update.
  FOREACH bad_amount IN ARRAY ARRAY['0', '-10', 'NaN'] LOOP
    PERFORM pg_temp.expect_error(format(
      'INSERT INTO public.expenses (description, amount, currency, paid_by, created_by, date)
       VALUES (''EAC bad'', %L, ''USD'', %L, %L, now())', bad_amount, payer, payer), amount_error);
    PERFORM pg_temp.expect_error(format(
      'UPDATE public.expenses SET amount = %L WHERE id = %L', bad_amount, e), amount_error);
  END LOOP;

  -- 4. Negative and NaN splits are refused.
  FOREACH bad_amount IN ARRAY ARRAY['-1', 'NaN'] LOOP
    PERFORM pg_temp.expect_error(format(
      'UPDATE public.expense_splits SET amount = %L WHERE expense_id = %L AND user_id = %L',
      bad_amount, e, friend), split_error);
  END LOOP;

  -- 5. One person cannot be on the same expense twice.
  PERFORM pg_temp.expect_error(format(
    'INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type) VALUES (%L, %L, 5, ''exact'')',
    e, friend), duplicate_error);
END $$;

ROLLBACK;
