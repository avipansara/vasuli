-- create_expense / update_expense (pending migration
-- 20261214100000_atomic_expense_writes.sql): an expense and its splits are
-- written in one transaction, the splits must add up to the amount, and a
-- rejected call leaves nothing behind. Legacy expenses whose splits are off by
-- a few cents can still have their other fields edited.
--
-- Run with `npm run test:db`. Every fixture is rolled back at the end.
BEGIN;

CREATE FUNCTION pg_temp.act_as(auth_id uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('sub', auth_id, 'role', 'authenticated')::text, true);
END;
$$;

-- Expect `stmt` to fail. When expected_code is not null, SQLERRM must equal it.
CREATE FUNCTION pg_temp.expect_error(stmt text, expected_code text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    IF expected_code IS NOT NULL AND SQLERRM IS DISTINCT FROM expected_code THEN
      RAISE EXCEPTION 'Expected %, got %: %', expected_code, SQLERRM, stmt;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected failure but statement succeeded: %', stmt;
END;
$$;

GRANT EXECUTE ON FUNCTION pg_temp.act_as(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.expect_error(text, text) TO authenticated;

-- 1. Only signed-in users can call the commands.
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.create_expense(jsonb, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute create_expense';
  END IF;
  IF has_function_privilege('anon', 'public.update_expense(uuid, jsonb, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute update_expense';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.create_expense(jsonb, jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.update_expense(uuid, jsonb, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated cannot execute the expense commands';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.create_expense(jsonb, jsonb)'::regprocedure)
     OR (SELECT prosecdef FROM pg_proc WHERE oid = 'public.update_expense(uuid, jsonb, jsonb)'::regprocedure) THEN
    RAISE EXCEPTION 'Expense commands must be SECURITY INVOKER so RLS applies';
  END IF;
  -- Older app builds still write the tables directly.
  IF NOT has_table_privilege('authenticated', 'public.expenses', 'INSERT')
     OR NOT has_table_privilege('authenticated', 'public.expense_splits', 'INSERT') THEN
    RAISE EXCEPTION 'Direct expense table grants were revoked';
  END IF;
END $$;

DO $$
DECLARE
  owner    constant uuid := 'ae000000-0000-0000-0000-000000000001';
  friend   constant uuid := 'ae000000-0000-0000-0000-000000000002';
  member   constant uuid := 'ae000000-0000-0000-0000-000000000003';
  stranger constant uuid := 'ae000000-0000-0000-0000-000000000004';
  no_profile constant uuid := 'ae000000-0000-0000-0000-000000000009';
  g constant uuid := 'ae100000-0000-0000-0000-000000000001';
  e public.expenses;
  direct_id uuid;
  group_id uuid;
  legacy_id uuid;
  legacy_empty_id uuid;
  deleted_id uuid;
  n integer;
  total numeric;
  pct numeric;
  splits_text text;

  base jsonb;
  two_way jsonb;
BEGIN
  INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous) VALUES
    (owner,'authenticated','authenticated','aew-owner@example.invalid',now(),now(),false,false),
    (friend,'authenticated','authenticated','aew-friend@example.invalid',now(),now(),false,false),
    (member,'authenticated','authenticated','aew-member@example.invalid',now(),now(),false,false),
    (stranger,'authenticated','authenticated','aew-stranger@example.invalid',now(),now(),false,false),
    (no_profile,'authenticated','authenticated','aew-noprofile@example.invalid',now(),now(),false,false);
  INSERT INTO public.users (id, name, email, auth_user_id) VALUES
    (owner,'AEW owner','aew-owner@example.invalid',owner),
    (friend,'AEW friend','aew-friend@example.invalid',friend),
    (member,'AEW member','aew-member@example.invalid',member),
    (stranger,'AEW stranger','aew-stranger@example.invalid',stranger);
  INSERT INTO public.friendships (user_id, friend_id, status) VALUES (owner, friend, 'accepted');
  INSERT INTO public.groups (id, name) VALUES (g, 'AEW group');
  INSERT INTO public.group_members (group_id, user_id, role) VALUES
    (g, owner, 'admin'), (g, friend, 'member'), (g, member, 'member');

  -- Legacy rows written before the sum check: splits off by 0.03, and none.
  INSERT INTO public.expenses (description, amount, currency, paid_by, created_by, date, category)
  VALUES ('AEW legacy', 10, 'USD', owner, owner, now() - interval '200 days', 'food')
  RETURNING id INTO legacy_id;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (legacy_id, owner, 5, 'equal'), (legacy_id, friend, 5.03, 'equal');
  INSERT INTO public.expenses (description, amount, currency, paid_by, created_by, date)
  VALUES ('AEW legacy no splits', 12, 'USD', owner, owner, now() - interval '200 days')
  RETURNING id INTO legacy_empty_id;
  INSERT INTO public.expenses (description, amount, currency, paid_by, created_by, date, deleted_at, deleted_by)
  VALUES ('AEW deleted', 8, 'USD', owner, owner, now(), now(), owner)
  RETURNING id INTO deleted_id;
  INSERT INTO public.expense_splits (expense_id, user_id, amount, split_type)
  VALUES (deleted_id, owner, 4, 'equal'), (deleted_id, friend, 4, 'equal');

  base := jsonb_build_object(
    'groupId', NULL, 'description', 'AEW base', 'amount', 30, 'currency', 'USD',
    'paidBy', owner, 'category', 'food', 'date', '2026-12-01T18:30:00Z',
    'imageUrl', NULL, 'notes', 'dinner');
  two_way := jsonb_build_array(
    jsonb_build_object('userId', owner, 'amount', 15, 'splitType', 'equal'),
    jsonb_build_object('userId', friend, 'amount', 15, 'splitType', 'equal'));

  -- 2. A session with no app profile is rejected.
  PERFORM pg_temp.act_as(no_profile);
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)', base, two_way),
    'EXPENSE_UNAUTHENTICATED');
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb)', legacy_id, '{"notes":"x"}'),
    'EXPENSE_UNAUTHENTICATED');
  RESET ROLE;

  -- 3. Direct expense between friends: row returned, every split written,
  --    created_by defaults to the caller, the new-expense trigger fired once.
  PERFORM pg_temp.act_as(owner);
  SET LOCAL ROLE authenticated;
  e := public.create_expense(base || '{"description":"AEW direct"}', two_way);
  direct_id := e.id;
  IF e.description <> 'AEW direct' OR e.amount <> 30 OR e.currency <> 'USD' OR e.paid_by <> owner
     OR e.created_by <> owner OR e.group_id IS NOT NULL OR e.category <> 'food' OR e.notes <> 'dinner'
     OR e.image_url IS NOT NULL OR e.date <> '2026-12-01T18:30:00Z'::timestamptz OR e.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'create_expense returned the wrong row: %', row_to_json(e);
  END IF;
  SELECT count(*), sum(amount) INTO n, total FROM public.expense_splits WHERE expense_id = direct_id;
  IF n <> 2 OR total <> 30 THEN RAISE EXCEPTION 'Direct expense splits: % rows totalling %', n, total; END IF;
  RESET ROLE;
  SELECT count(*) INTO n FROM public.push_notification_events
  WHERE event_type = 'expense_added' AND subject_id = direct_id;
  IF n <> 1 THEN RAISE EXCEPTION 'New-expense notification trigger did not record the expense'; END IF;

  -- 4. Group expense paid by another member, with percentage splits.
  PERFORM pg_temp.act_as(owner);
  SET LOCAL ROLE authenticated;
  e := public.create_expense(
    base || jsonb_build_object('description', 'AEW group', 'groupId', g, 'paidBy', member, 'amount', 30.01),
    jsonb_build_array(
      jsonb_build_object('userId', owner, 'amount', 10, 'splitType', 'percentage', 'percentage', 33.333333),
      jsonb_build_object('userId', friend, 'amount', 10, 'splitType', 'percentage', 'percentage', 33.333333),
      jsonb_build_object('userId', member, 'amount', 10.01, 'splitType', 'percentage', 'percentage', 33.333334)));
  group_id := e.id;
  IF e.group_id <> g OR e.paid_by <> member OR e.created_by <> owner OR e.amount <> 30.01 THEN
    RAISE EXCEPTION 'Group create_expense returned the wrong row: %', row_to_json(e);
  END IF;
  SELECT count(*), sum(amount), max(percentage) INTO n, total, pct FROM public.expense_splits WHERE expense_id = group_id;
  IF n <> 3 OR total <> 30.01 OR pct <> 33.33 THEN
    RAISE EXCEPTION 'Group expense splits: % rows totalling %, max percentage %', n, total, pct;
  END IF;
  RESET ROLE;

  -- 5. Rejected creates write nothing.
  PERFORM pg_temp.act_as(owner);
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject mismatch"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 15, 'splitType', 'exact'),
                      jsonb_build_object('userId', friend, 'amount', 14.99, 'splitType', 'exact'))),
    'EXPENSE_SPLIT_SUM_MISMATCH');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject duplicate"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 15, 'splitType', 'equal'),
                      jsonb_build_object('userId', upper(owner::text), 'amount', 15, 'splitType', 'equal'))),
    'EXPENSE_SPLIT_DUPLICATE_USER');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject 3 decimals","amount":30.001}', two_way), 'EXPENSE_AMOUNT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject zero","amount":0}', '[]'), 'EXPENSE_AMOUNT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject negative","amount":-30}', two_way), 'EXPENSE_AMOUNT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject string amount","amount":"30"}', two_way), 'EXPENSE_AMOUNT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    (base - 'amount') || '{"description":"AEW reject missing amount"}', two_way), 'EXPENSE_AMOUNT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject eur","currency":"EUR"}', two_way), 'EXPENSE_CURRENCY_UNSUPPORTED');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    (base - 'currency') || '{"description":"AEW reject no currency"}', two_way), 'EXPENSE_CURRENCY_UNSUPPORTED');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject empty splits"}', '[]'), 'EXPENSE_SPLITS_REQUIRED');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, NULL)',
    base || '{"description":"AEW reject null splits"}'), 'EXPENSE_SPLITS_REQUIRED');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject object splits"}', two_way -> 0), 'EXPENSE_SPLITS_REQUIRED');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"   "}', two_way), 'EXPENSE_DESCRIPTION_REQUIRED');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base - 'description', two_way), 'EXPENSE_DESCRIPTION_REQUIRED');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject negative split","amount":10}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 15, 'splitType', 'exact'),
                      jsonb_build_object('userId', friend, 'amount', -5, 'splitType', 'exact'))),
    'EXPENSE_SPLIT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject split decimals"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 15.005, 'splitType', 'exact'),
                      jsonb_build_object('userId', friend, 'amount', 14.995, 'splitType', 'exact'))),
    'EXPENSE_SPLIT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject split type"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 15, 'splitType', 'shares'),
                      jsonb_build_object('userId', friend, 'amount', 15, 'splitType', 'equal'))),
    'EXPENSE_SPLIT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject split user"}',
    jsonb_build_array(jsonb_build_object('amount', 15, 'splitType', 'equal'),
                      jsonb_build_object('userId', friend, 'amount', 15, 'splitType', 'equal'))),
    'EXPENSE_SPLIT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject split null amount"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', NULL, 'splitType', 'equal'),
                      jsonb_build_object('userId', friend, 'amount', 30, 'splitType', 'equal'))),
    'EXPENSE_SPLIT_INVALID');
  -- The RLS split guard still applies: a stranger cannot be put on the bill,
  -- and the expense row written before the splits is rolled back with them.
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject stranger"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 15, 'splitType', 'equal'),
                      jsonb_build_object('userId', stranger, 'amount', 15, 'splitType', 'equal'))));
  -- A group member who is not a friend cannot be split with outside the group.
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || '{"description":"AEW reject member outside group"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 15, 'splitType', 'equal'),
                      jsonb_build_object('userId', member, 'amount', 15, 'splitType', 'equal'))));
  -- created_by must be the caller.
  PERFORM pg_temp.expect_error(format('SELECT public.create_expense(%L::jsonb, %L::jsonb)',
    base || jsonb_build_object('description', 'AEW reject forged creator', 'createdBy', friend), two_way));
  RESET ROLE;

  SELECT count(*) INTO n FROM public.expenses WHERE description LIKE 'AEW reject%' OR btrim(description) = '';
  IF n <> 0 THEN RAISE EXCEPTION 'Rejected creates left % expense rows behind', n; END IF;
  -- Three fixtures plus the two accepted creates.
  SELECT count(*) INTO n FROM public.expenses WHERE created_by IN (owner, friend, member, stranger);
  IF n <> 5 THEN RAISE EXCEPTION 'Expected only the two accepted creates, found % expenses', n; END IF;

  -- 6. Updates: replace splits, keep untouched fields, JSON null clears.
  PERFORM pg_temp.act_as(owner);
  SET LOCAL ROLE authenticated;
  e := public.update_expense(direct_id,
    '{"description":"AEW direct edited","notes":null}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 10, 'splitType', 'exact'),
                      jsonb_build_object('userId', friend, 'amount', 20, 'splitType', 'exact')));
  IF e.id <> direct_id OR e.description <> 'AEW direct edited' OR e.notes IS NOT NULL
     OR e.category <> 'food' OR e.amount <> 30 OR e.currency <> 'USD' THEN
    RAISE EXCEPTION 'update_expense returned the wrong row: %', row_to_json(e);
  END IF;
  SELECT string_agg(user_id::text || ':' || amount::text || ':' || split_type, ',' ORDER BY amount)
  INTO splits_text FROM public.expense_splits WHERE expense_id = direct_id;
  IF splits_text <> format('%s:10.00:exact,%s:20.00:exact', owner, friend) THEN
    RAISE EXCEPTION 'Splits were not replaced: %', splits_text;
  END IF;

  e := public.update_expense(direct_id, '{"amount":40.5,"currency":"GBP"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 20.25, 'splitType', 'equal'),
                      jsonb_build_object('userId', friend, 'amount', 20.25, 'splitType', 'equal')));
  IF e.amount <> 40.5 OR e.currency <> 'GBP' THEN RAISE EXCEPTION 'Amount and splits were not changed together'; END IF;

  -- 7. A rejected split replacement leaves the old splits intact.
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb, %L::jsonb)', direct_id,
    '{"description":"AEW should not stick"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 20.25, 'splitType', 'equal'),
                      jsonb_build_object('userId', owner, 'amount', 20.25, 'splitType', 'equal'))),
    'EXPENSE_SPLIT_DUPLICATE_USER');
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb, %L::jsonb)', direct_id,
    '{"description":"AEW should not stick"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 20, 'splitType', 'equal'),
                      jsonb_build_object('userId', friend, 'amount', 20, 'splitType', 'equal'))),
    'EXPENSE_SPLIT_SUM_MISMATCH');
  -- The stranger split passes validation, so the old splits are deleted
  -- before RLS rejects the insert: the whole call must roll back.
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb, %L::jsonb)', direct_id,
    '{"description":"AEW should not stick"}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 20.25, 'splitType', 'equal'),
                      jsonb_build_object('userId', stranger, 'amount', 20.25, 'splitType', 'equal'))));
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb, %L::jsonb)', direct_id,
    '{}', '[]'), 'EXPENSE_SPLITS_REQUIRED');
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb, %L::jsonb)', direct_id,
    '{}', '{"userId":"x"}'), 'EXPENSE_SPLITS_REQUIRED');
  SELECT string_agg(user_id::text || ':' || amount::text, ',' ORDER BY user_id)
  INTO splits_text FROM public.expense_splits WHERE expense_id = direct_id;
  IF splits_text <> format('%s:20.25,%s:20.25', owner, friend) THEN
    RAISE EXCEPTION 'A rejected update changed the splits: %', splits_text;
  END IF;
  SELECT count(*) INTO n FROM public.expenses WHERE id = direct_id AND description = 'AEW direct edited' AND amount = 40.5;
  IF n <> 1 THEN RAISE EXCEPTION 'A rejected update changed the expense row'; END IF;

  -- 8. Changing the amount without matching splits is rejected.
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb)', direct_id, '{"amount":41}'),
    'EXPENSE_SPLIT_SUM_MISMATCH');
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb)', direct_id, '{"amount":0}'),
    'EXPENSE_AMOUNT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb)', direct_id, '{"amount":null}'),
    'EXPENSE_AMOUNT_INVALID');
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb)', direct_id, '{"description":" "}'),
    'EXPENSE_DESCRIPTION_REQUIRED');
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb)', direct_id, '{"currency":"EUR"}'),
    'EXPENSE_CURRENCY_UNSUPPORTED');
  -- The same amount, sent again, still matches.
  e := public.update_expense(direct_id, '{"amount":40.5}');
  IF e.amount <> 40.5 THEN RAISE EXCEPTION 'Resending the amount failed'; END IF;

  -- 9. Legacy rows: non-money fields stay editable, the amount does not
  --    change unless the splits are fixed with it.
  e := public.update_expense(legacy_id, '{"description":"AEW legacy renamed","category":null}');
  IF e.description <> 'AEW legacy renamed' OR e.category IS NOT NULL OR e.amount <> 10 THEN
    RAISE EXCEPTION 'Legacy expense description edit failed: %', row_to_json(e);
  END IF;
  e := public.update_expense(legacy_empty_id, '{"notes":"no splits yet"}');
  IF e.notes <> 'no splits yet' THEN RAISE EXCEPTION 'Legacy expense with no splits could not be edited'; END IF;
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb)', legacy_id, '{"amount":12}'),
    'EXPENSE_SPLIT_SUM_MISMATCH');
  e := public.update_expense(legacy_id, '{"amount":10}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 5, 'splitType', 'equal'),
                      jsonb_build_object('userId', friend, 'amount', 5, 'splitType', 'equal')));
  SELECT sum(amount) INTO total FROM public.expense_splits WHERE expense_id = legacy_id;
  IF total <> 10 THEN RAISE EXCEPTION 'Fixing legacy splits failed: %', total; END IF;

  -- 10. Deleted, missing, and other people's expenses are not found.
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb)', deleted_id, '{"notes":"x"}'),
    'EXPENSE_NOT_FOUND');
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb)', gen_random_uuid(), '{"notes":"x"}'),
    'EXPENSE_NOT_FOUND');
  RESET ROLE;

  PERFORM pg_temp.act_as(stranger);
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb, %L::jsonb)', direct_id,
    '{"description":"AEW hijacked"}',
    jsonb_build_array(jsonb_build_object('userId', stranger, 'amount', 40.5, 'splitType', 'exact'))),
    'EXPENSE_NOT_FOUND');
  RESET ROLE;
  -- A split participant who neither created nor paid cannot edit it either.
  PERFORM pg_temp.act_as(friend);
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb)', direct_id,
    '{"description":"AEW hijacked"}'), 'EXPENSE_NOT_FOUND');
  RESET ROLE;

  -- 11. A creator outside the split cannot see its splits (expense_splits
  --     SELECT), so cannot delete them: replacing them must fail rather than
  --     leave the old splits next to the new ones.
  INSERT INTO public.friendships (user_id, friend_id, status) VALUES (friend, stranger, 'accepted');
  PERFORM pg_temp.act_as(friend);
  SET LOCAL ROLE authenticated;
  e := public.create_expense(base || jsonb_build_object('description', 'AEW for others', 'paidBy', owner),
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 15, 'splitType', 'equal'),
                      jsonb_build_object('userId', stranger, 'amount', 15, 'splitType', 'equal')));
  e := public.update_expense(e.id, '{"description":"AEW for others renamed"}');
  PERFORM pg_temp.expect_error(format('SELECT public.update_expense(%L, %L::jsonb, %L::jsonb)', e.id, '{}',
    jsonb_build_array(jsonb_build_object('userId', owner, 'amount', 10, 'splitType', 'exact'),
                      jsonb_build_object('userId', stranger, 'amount', 20, 'splitType', 'exact'))),
    'EXPENSE_SPLIT_SUM_MISMATCH');
  RESET ROLE;
  SELECT count(*), sum(amount) INTO n, total FROM public.expense_splits WHERE expense_id = e.id;
  IF n <> 2 OR total <> 30 THEN RAISE EXCEPTION 'Hidden splits were duplicated: % rows totalling %', n, total; END IF;

  SELECT count(*) INTO n FROM public.expenses WHERE description IN ('AEW hijacked', 'AEW should not stick');
  IF n <> 0 THEN RAISE EXCEPTION 'A rejected update changed an expense'; END IF;
  SELECT count(*) INTO n FROM public.expenses WHERE id = deleted_id AND notes IS NULL AND deleted_at IS NOT NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'A deleted expense was changed'; END IF;
END $$;

ROLLBACK;
