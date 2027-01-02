-- Expense amounts and splits are checked by the tables, not only by
-- create_expense and update_expense.
--
-- App builds before 1.0.34 write these tables directly, so their grants stay
-- in place and the checks in those functions can be bypassed. A direct write
-- could store a negative expense, or list one person twice on an expense and
-- count both splits in their balance.
--
-- NaN is refused by name because Postgres sorts it above every number, so
-- 'NaN' > 0 is true. A split of 0 stays valid: a person can be on an expense
-- and owe nothing.
--
-- These do not check that the splits add up to the amount. Older builds save
-- the expense and its splits in separate requests, so the two disagree for a
-- moment on every write.

ALTER TABLE public.expenses
  ADD CONSTRAINT expenses_amount_positive_check
  CHECK (amount > 0 AND amount <> 'NaN'::numeric);

ALTER TABLE public.expense_splits
  ADD CONSTRAINT expense_splits_amount_not_negative_check
  CHECK (amount >= 0 AND amount <> 'NaN'::numeric),
  ADD CONSTRAINT expense_splits_expense_id_user_id_key
  UNIQUE (expense_id, user_id);
