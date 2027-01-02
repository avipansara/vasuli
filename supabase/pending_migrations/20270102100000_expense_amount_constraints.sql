-- Gives every database the same checks on expense amounts and splits.
--
-- Production and Dev were first set up from a schema script that had most of
-- these constraints. 001_initial_schema.sql left them out, so a database built
-- from the migrations accepts a negative expense, or one person twice on an
-- expense. Each constraint is dropped if present and added again under the name
-- it already has in production, so the result is the same either way.
--
-- NaN is refused by name because Postgres sorts it above every number, so
-- 'NaN' > 0 is true. A split of 0 stays valid: a person can be on an expense
-- and owe nothing.
--
-- These do not check that the splits add up to the amount. App builds before
-- 1.0.34 save the expense and its splits in separate requests, so the two
-- disagree for a moment on every write.

ALTER TABLE public.expenses
  DROP CONSTRAINT IF EXISTS expenses_amount_check,
  ADD CONSTRAINT expenses_amount_check
  CHECK (amount > 0 AND amount <> 'NaN'::numeric);

ALTER TABLE public.expense_splits
  DROP CONSTRAINT IF EXISTS expense_splits_amount_check,
  ADD CONSTRAINT expense_splits_amount_check
  CHECK (amount >= 0 AND amount <> 'NaN'::numeric),
  DROP CONSTRAINT IF EXISTS expense_splits_expense_id_user_id_key,
  ADD CONSTRAINT expense_splits_expense_id_user_id_key
  UNIQUE (expense_id, user_id);
