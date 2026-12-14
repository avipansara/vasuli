-- App Review demo friends.
--
-- The reviewer account's demo data (groups and expenses) is created by the
-- app on sign-in (services/app-review-demo-service.ts). The app cannot create
-- other people's profiles or accepted friendships, so run this once per
-- project in the Supabase SQL Editor after the reviewer has signed in at
-- least once.
--
-- 1. Replace REPLACE_WITH_REVIEWER_EMAIL with the reviewer account's email.
-- 2. Run. Safe to rerun. Keep the populated copy out of Git.

DO $$
DECLARE
  reviewer_email constant text := lower(btrim('REPLACE_WITH_REVIEWER_EMAIL'));
  v_reviewer_id uuid;
  friend record;
  v_friend_id uuid;
BEGIN
  IF reviewer_email LIKE 'replace_with%' THEN
    RAISE EXCEPTION 'Replace REPLACE_WITH_REVIEWER_EMAIL with the reviewer email first';
  END IF;

  SELECT u.id INTO v_reviewer_id
  FROM public.users u
  WHERE lower(btrim(u.email)) = reviewer_email AND u.auth_user_id IS NOT NULL
  ORDER BY u.created_at
  LIMIT 1;
  IF v_reviewer_id IS NULL THEN
    RAISE EXCEPTION 'No signed-in profile for %; sign in as the reviewer first', reviewer_email;
  END IF;

  FOR friend IN
    SELECT * FROM (VALUES
      ('Maya Rao', 'maya.demo@vasuli.app'),
      ('Ben Carter', 'ben.demo@vasuli.app'),
      ('Sofia Kim', 'sofia.demo@vasuli.app')
    ) AS f(name, email)
  LOOP
    SELECT u.id INTO v_friend_id FROM public.users u WHERE lower(btrim(u.email)) = friend.email LIMIT 1;
    IF v_friend_id IS NULL THEN
      INSERT INTO public.users (name, email, is_active)
      VALUES (friend.name, friend.email, true)
      RETURNING id INTO v_friend_id;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE (f.user_id = v_reviewer_id AND f.friend_id = v_friend_id)
         OR (f.user_id = v_friend_id AND f.friend_id = v_reviewer_id)
    ) THEN
      INSERT INTO public.friendships (user_id, friend_id, status)
      VALUES (v_reviewer_id, v_friend_id, 'accepted');
    ELSE
      UPDATE public.friendships SET status = 'accepted'
      WHERE (user_id = v_reviewer_id AND friend_id = v_friend_id)
         OR (user_id = v_friend_id AND friend_id = v_reviewer_id);
    END IF;
  END LOOP;
END;
$$;
