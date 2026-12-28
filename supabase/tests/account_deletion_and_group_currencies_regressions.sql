-- Account deletion for settled people, and Groups home balances per currency
-- (20261225130000).
-- Run against LOCAL Supabase only, isolated transaction, rolls back.
BEGIN;
-- @include supabase/tests/helpers/session.sql

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous)
SELECT ('d2000000-0000-0000-0000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'adg-' || n || '@example.invalid', now(), now(), false, false FROM generate_series(1, 2) n;
INSERT INTO public.users (id, name, email, auth_user_id)
SELECT id, 'ADG ' || right(id::text, 1), email, id FROM auth.users WHERE email LIKE 'adg-%';

DO $$
DECLARE
  me     constant uuid := 'd2000000-0000-0000-0000-000000000001';
  friend constant uuid := 'd2000000-0000-0000-0000-000000000002';
  trip   constant uuid := 'd2100000-0000-0000-0000-000000000001';
  quiet  constant uuid := 'd2100000-0000-0000-0000-000000000002';
  expense uuid;
  item record;
  summary record;
BEGIN
  INSERT INTO public.friendships (user_id, friend_id, status) VALUES (me, friend, 'accepted');
  INSERT INTO public.groups (id, name) VALUES (trip, 'Trip'), (quiet, 'Quiet');
  INSERT INTO public.group_members (group_id, user_id, role)
  SELECT g, u, 'admin' FROM unnest(ARRAY[trip, quiet]) g, unnest(ARRAY[me, friend]) u;

  -- In the trip group I am owed $10 and owe £10; directly I owe $10.
  FOR item IN SELECT * FROM (VALUES
    (trip, 'USD', me, friend), (trip, 'GBP', friend, me), (NULL::uuid, 'USD', friend, me)
  ) v(group_id, currency, payer, ower) LOOP
    INSERT INTO public.expenses (group_id, description, amount, currency, paid_by, created_by, date)
    VALUES (item.group_id, 'Expense', 10, item.currency, item.payer, item.payer, now()) RETURNING id INTO expense;
    INSERT INTO public.expense_splits (expense_id, user_id, amount) VALUES (expense, item.ower, 10);
  END LOOP;

  PERFORM pg_temp.act_as(me);
  SELECT * INTO summary FROM public.get_groups_home_summaries() s WHERE s.id = trip;
  IF summary.balances IS DISTINCT FROM '[{"currency": "GBP", "amount": -10.00}, {"currency": "USD", "amount": 10.00}]'::jsonb THEN
    RAISE EXCEPTION 'currencies were mixed: %', summary.balances;
  END IF;
  SELECT * INTO summary FROM public.get_groups_home_summaries() s WHERE s.id = quiet;
  IF summary.balances <> '[]'::jsonb OR summary.your_balance <> 0 THEN
    RAISE EXCEPTION 'group with no expenses has a balance: % %', summary.balances, summary.your_balance;
  END IF;

  -- Deleting the £ expense settles it; the $ balances still block deletion.
  UPDATE public.expenses SET deleted_at = now() WHERE group_id = trip AND currency = 'GBP';
  PERFORM pg_temp.expect_error(format('SELECT public.delete_account_data(%L, NULL)', me), 'ACCOUNT_HAS_OUTSTANDING_BALANCES');

  -- Cancel the $10 owed to me in the group against the $10 I owe directly.
  INSERT INTO public.settlement_operations (id, actor_user_id, friend_user_id, mode, currency, payment_intent_id,
    requested_payment_amount, expected_balance)
  VALUES ('d2200000-0000-0000-0000-000000000001', me, friend, 'all_balances', 'USD', gen_random_uuid(), 0, 0);
  INSERT INTO public.settlement_cancellations (operation_id, group_id, amount, signed_group_balance_delta, currency)
  VALUES ('d2200000-0000-0000-0000-000000000001', trip, 10, -10, 'USD');
  SELECT * INTO summary FROM public.get_groups_home_summaries() s WHERE s.id = trip;
  IF summary.balances <> '[]'::jsonb THEN RAISE EXCEPTION 'cancellation ignored: %', summary.balances; END IF;

  PERFORM public.delete_account_data(me, NULL);
  IF (SELECT name FROM public.users WHERE id = me) <> 'Deleted User' THEN
    RAISE EXCEPTION 'settled account was not deleted';
  END IF;
END;
$$;

-- Only signed-in users can read Groups home.
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.get_groups_home_summaries()', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.get_groups_home_summaries()', 'EXECUTE') THEN
    RAISE EXCEPTION 'wrong grants on get_groups_home_summaries';
  END IF;
END;
$$;

ROLLBACK;
