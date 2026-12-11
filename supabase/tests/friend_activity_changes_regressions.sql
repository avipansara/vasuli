-- Friend page edit events carry what changed; nothing else from the metadata.
-- All fixtures roll back.
-- psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/friend_activity_changes_regressions.sql
BEGIN;
CREATE TEMP TABLE _fac_ids (
  me uuid, friend uuid, expense uuid,
  amount_edit uuid, legacy_edit uuid, string_edit uuid, deletion uuid
) ON COMMIT DROP;
INSERT INTO _fac_ids VALUES (
  'b1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002',
  'b3000000-0000-0000-0000-000000000001',
  'b4000000-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000002',
  'b4000000-0000-0000-0000-000000000003', 'b4000000-0000-0000-0000-000000000004'
);

INSERT INTO auth.users (id, aud, role, email, created_at, updated_at, is_sso_user, is_anonymous)
SELECT id, 'authenticated', 'authenticated', email, '2026-01-01', '2026-01-01', false, false
  FROM _fac_ids, LATERAL (VALUES (me, 'fac-me@example.invalid'), (friend, 'fac-friend@example.invalid')) v(id, email);
INSERT INTO public.users (id, name, auth_user_id, created_at)
SELECT id, name, id, '2026-01-01'
  FROM _fac_ids, LATERAL (VALUES (me, 'Avi'), (friend, 'Priya')) v(id, name);
INSERT INTO public.friendships (user_id, friend_id, status)
SELECT me, friend, 'accepted' FROM _fac_ids;

-- Direct expense: I paid 24, split evenly.
INSERT INTO public.expenses (id, description, amount, currency, paid_by, created_by, date)
SELECT expense, 'Dinner', 24, 'USD', me, me, '2026-12-01' FROM _fac_ids;
INSERT INTO public.expense_splits (id, expense_id, user_id, amount, split_type)
SELECT gen_random_uuid(), expense, me, 12, 'equal' FROM _fac_ids
UNION ALL SELECT gen_random_uuid(), expense, friend, 12, 'equal' FROM _fac_ids;

INSERT INTO public.activities (id, type, user_id, user_name, target_id, description, amount, metadata, created_at)
SELECT amount_edit, 'expense_updated', me, 'Avi', expense, 'Updated: Dinner', 24,
       jsonb_build_object('participantIds', jsonb_build_array(me, friend),
                          'changes', jsonb_build_array(jsonb_build_object('field', 'amount', 'from', 20, 'to', 24))),
       '2026-12-02'::timestamptz
  FROM _fac_ids
UNION ALL
SELECT legacy_edit, 'expense_updated', me, 'Avi', expense, 'Updated: Dinner', 24,
       jsonb_build_object('participantIds', jsonb_build_array(me, friend)), '2026-12-03'::timestamptz
  FROM _fac_ids
UNION ALL
-- Older clients stored the metadata as a JSON string.
SELECT string_edit, 'expense_updated', me, 'Avi', expense, 'Updated: Dinner', 24,
       to_jsonb('{"changes":[{"field":"date"}]}'::text), '2026-12-04'::timestamptz
  FROM _fac_ids
UNION ALL
SELECT deletion, 'expense_deleted', me, 'Avi', gen_random_uuid(), 'Deleted: Cab', 10,
       jsonb_build_object('participantIds', jsonb_build_array(me, friend)), '2026-12-05'::timestamptz
  FROM _fac_ids;

GRANT SELECT ON _fac_ids TO authenticated;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', json_build_object('sub', me::text, 'role', 'authenticated')::text, true) FROM _fac_ids;

DO $$
DECLARE f _fac_ids%ROWTYPE; detail jsonb; event jsonb;
BEGIN
  SELECT * INTO f FROM _fac_ids;
  detail := public.get_friend_detail_read_model(f.friend);
  IF jsonb_array_length(detail -> 'activities') <> 4 THEN
    RAISE EXCEPTION 'expected 4 friend activities, got %', detail -> 'activities';
  END IF;

  SELECT a INTO event FROM jsonb_array_elements(detail -> 'activities') a WHERE a ->> 'id' = f.amount_edit::text;
  IF event -> 'changes' IS DISTINCT FROM '[{"field": "amount", "from": 20, "to": 24}]'::jsonb THEN
    RAISE EXCEPTION 'amount edit lost its changes: %', event;
  END IF;
  IF event ? 'participantIds' OR event ? 'metadata' THEN
    RAISE EXCEPTION 'participant ids leaked into the friend activity payload: %', event;
  END IF;

  FOR event IN
    SELECT a FROM jsonb_array_elements(detail -> 'activities') a
     WHERE a ->> 'id' IN (f.legacy_edit::text, f.string_edit::text, f.deletion::text)
  LOOP
    IF event -> 'changes' <> 'null'::jsonb THEN
      RAISE EXCEPTION 'activity without a stored change list returned changes: %', event;
    END IF;
  END LOOP;
END $$;
RESET ROLE;
ROLLBACK;
