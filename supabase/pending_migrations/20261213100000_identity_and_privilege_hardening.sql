-- Identity and privilege hardening.
--
-- 1. Identity: RLS no longer trusts public.users.email. The legacy email
--    bridge now compares against the verified Supabase Auth JWT email only,
--    and only for profile rows that are not yet linked to an auth user.
--    End-user sessions cannot change their profile email or relink a profile.
-- 2. Profiles: users are visible only to themselves and to people they share
--    a friendship, group, expense, settlement or invitation with. Exact-email
--    lookup and invite previews go through narrow RPCs.
-- 3. Settlements: the raw table is read-only for clients; every money
--    movement goes through commit/reverse_settlement_operation.
-- 4. Friendships: clients can only create pending requests; only the
--    recipient can accept or decline. Link/QR invites are accepted through
--    accept_friend_invite, which requires the inviter's private invite code,
--    a matching email invitation, or a pending request from the inviter.
-- 5. Splits: a split may only name the payer, the creator, their accepted
--    friends, or members of the expense's group.
-- 6. Functions: account deletion and legacy read models are no longer
--    executable by anon / authenticated callers that should not reach them.
--
-- Guards check current_user rather than the role GUC so SECURITY DEFINER
-- commands (which run as their owner) are not blocked.

-- ---------------------------------------------------------------------------
-- 1. Identity
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.current_app_user_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  -- Verified Supabase Auth email only. Never public.users.email, which the
  -- profile owner could previously edit.
  SELECT NULLIF(lower(btrim((SELECT auth.jwt() ->> 'email'))), '')
$$;

CREATE OR REPLACE FUNCTION private.can_act_as_user(target_user_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id::text = target_user_id
      AND (
        u.auth_user_id = (SELECT auth.uid())
        -- Legacy rows created before auth linking: matched by the verified
        -- JWT email, and only while no auth user has claimed them.
        OR (
          u.auth_user_id IS NULL
          AND lower(btrim(u.email)) = private.current_app_user_email()
        )
      )
  )
$$;

CREATE OR REPLACE FUNCTION private.current_recurring_app_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT u.id
  FROM public.users u
  WHERE u.auth_user_id = (SELECT auth.uid())
     OR (
       u.auth_user_id IS NULL
       AND lower(btrim(u.email)) = private.current_app_user_email()
     )
  ORDER BY (u.auth_user_id = (SELECT auth.uid())) DESC NULLS LAST, u.id
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION private.guard_user_identity_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, private, pg_temp
AS $$
DECLARE
  jwt_email text;
BEGIN
  -- Check the role first: service_role and other server roles have no USAGE
  -- on schema private, so calling a private function before this would make
  -- every server-side write to users fail.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  jwt_email := private.current_app_user_email();

  IF TG_OP = 'INSERT' THEN
    IF NEW.email IS NOT NULL AND lower(btrim(NEW.email)) IS DISTINCT FROM jwt_email THEN
      RAISE EXCEPTION 'USER_EMAIL_MUST_MATCH_SIGN_IN' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'USER_ID_IMMUTABLE' USING ERRCODE = '42501';
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email
     AND NEW.email IS NOT NULL
     AND lower(btrim(NEW.email)) IS DISTINCT FROM jwt_email THEN
    RAISE EXCEPTION 'USER_EMAIL_MUST_MATCH_SIGN_IN' USING ERRCODE = '42501';
  END IF;

  IF OLD.auth_user_id IS NOT NULL AND NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
    RAISE EXCEPTION 'USER_AUTH_LINK_IMMUTABLE' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_user_identity_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_user_identity_columns ON public.users;
CREATE TRIGGER guard_user_identity_columns
BEFORE INSERT OR UPDATE ON public.users
FOR EACH ROW EXECUTE FUNCTION private.guard_user_identity_columns();

-- ---------------------------------------------------------------------------
-- 2. Profile visibility
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.can_view_user(target_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  me uuid;
  my_email text := private.current_app_user_email();
BEGIN
  IF private.can_act_as_user(target_user_id::text) THEN
    RETURN true;
  END IF;

  SELECT u.id INTO me FROM public.users u WHERE u.auth_user_id = (SELECT auth.uid()) LIMIT 1;
  IF me IS NULL THEN
    RETURN false;
  END IF;

  RETURN
    EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE (f.user_id = me AND f.friend_id = target_user_id)
         OR (f.user_id = target_user_id AND f.friend_id = me)
    )
    OR EXISTS (
      SELECT 1
      FROM public.group_members mine
      JOIN public.group_members theirs ON theirs.group_id = mine.group_id
      WHERE mine.user_id = me AND theirs.user_id = target_user_id
    )
    OR EXISTS (
      SELECT 1
      FROM public.expenses e
      WHERE (
          e.paid_by = target_user_id
          OR e.created_by = target_user_id
          OR EXISTS (SELECT 1 FROM public.expense_splits s WHERE s.expense_id = e.id AND s.user_id = target_user_id)
        )
        AND (
          e.paid_by = me
          OR e.created_by = me
          OR EXISTS (SELECT 1 FROM public.expense_splits s WHERE s.expense_id = e.id AND s.user_id = me)
          OR (e.group_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.group_members gm WHERE gm.group_id = e.group_id AND gm.user_id = me
          ))
        )
    )
    OR EXISTS (
      SELECT 1 FROM public.settlements st
      WHERE (st.from_user_id = me AND st.to_user_id = target_user_id)
         OR (st.from_user_id = target_user_id AND st.to_user_id = me)
    )
    OR EXISTS (
      SELECT 1 FROM public.invitations i
      WHERE (i.inviter_id = target_user_id AND lower(btrim(i.invitee_email)) = my_email)
         OR (i.inviter_id = me AND EXISTS (
              SELECT 1 FROM public.users t
              WHERE t.id = target_user_id AND lower(btrim(t.email)) = lower(btrim(i.invitee_email))
            ))
    );
END;
$$;

REVOKE ALL ON FUNCTION private.can_view_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_view_user(uuid) TO authenticated;

DROP POLICY IF EXISTS "users_select_authenticated" ON public.users;
CREATE POLICY "users_select_authenticated"
ON public.users
FOR SELECT
TO authenticated
USING (private.can_view_user(id));

-- Exact-email lookup for Add Friend / invitations. Returns at most one
-- profile and never phone or push token.
CREATE OR REPLACE FUNCTION public.find_user_by_email(p_email text)
RETURNS TABLE (id uuid, name text, email text, avatar text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT u.id, u.name, u.email, u.avatar
  FROM public.users u
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND NULLIF(lower(btrim(p_email)), '') IS NOT NULL
    AND lower(btrim(u.email)) = lower(btrim(p_email))
    AND u.is_active
  ORDER BY (u.auth_user_id IS NOT NULL) DESC, u.created_at ASC NULLS LAST, u.id
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.find_user_by_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_user_by_email(text) TO authenticated;

-- Name and avatar for an invite link or QR code, before any relationship
-- exists. User IDs are not enumerable, and only display fields are returned.
CREATE OR REPLACE FUNCTION public.get_invite_profile(p_user_id uuid)
RETURNS TABLE (id uuid, name text, avatar text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT u.id, u.name, u.avatar
  FROM public.users u
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND u.id = p_user_id
    AND u.is_active
$$;

REVOKE ALL ON FUNCTION public.get_invite_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_invite_profile(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Settlements are written only by the settlement commands
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "settlements_insert_participant_authenticated" ON public.settlements;
DROP POLICY IF EXISTS "settlements_update_participant_authenticated" ON public.settlements;
DROP POLICY IF EXISTS "settlements_delete_participant_authenticated" ON public.settlements;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.settlements FROM authenticated, anon;

-- ---------------------------------------------------------------------------
-- 4. Friendships
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "friendships_insert_requester_authenticated" ON public.friendships;
CREATE POLICY "friendships_insert_requester_authenticated"
ON public.friendships
FOR INSERT
TO authenticated
WITH CHECK (private.can_act_as_user(user_id::text) AND status = 'pending');

CREATE OR REPLACE FUNCTION private.guard_friendship_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, private, pg_temp
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.friend_id IS DISTINCT FROM OLD.friend_id THEN
    RAISE EXCEPTION 'FRIENDSHIP_PARTICIPANTS_IMMUTABLE' USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  -- The recipient answers a pending request.
  IF OLD.status = 'pending' AND NEW.status IN ('accepted', 'declined')
     AND private.can_act_as_user(OLD.friend_id::text) THEN
    RETURN NEW;
  END IF;

  -- The requester asks again after a decline.
  IF OLD.status = 'declined' AND NEW.status = 'pending'
     AND private.can_act_as_user(OLD.user_id::text) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'FRIENDSHIP_TRANSITION_NOT_ALLOWED' USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION private.guard_friendship_transition() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_friendship_transition ON public.friendships;
CREATE TRIGGER guard_friendship_transition
BEFORE UPDATE ON public.friendships
FOR EACH ROW EXECUTE FUNCTION private.guard_friendship_transition();

-- Private, rotatable codes that make a shared link or QR code an
-- invitation. Only the owner can read their code.
CREATE TABLE IF NOT EXISTS private.friend_invite_codes (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE private.friend_invite_codes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_friend_invite_code(p_rotate boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, private, extensions, pg_temp
AS $$
DECLARE
  me uuid;
  result text;
BEGIN
  SELECT u.id INTO me FROM public.users u WHERE u.auth_user_id = (SELECT auth.uid()) LIMIT 1;
  IF me IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_rotate THEN
    DELETE FROM private.friend_invite_codes WHERE user_id = me;
  END IF;

  INSERT INTO private.friend_invite_codes (user_id, code)
  VALUES (me, encode(extensions.gen_random_bytes(12), 'hex'))
  ON CONFLICT (user_id) DO NOTHING;

  SELECT c.code INTO result FROM private.friend_invite_codes c WHERE c.user_id = me;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_friend_invite_code(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_friend_invite_code(boolean) TO authenticated;

-- Accept a friend invite link, QR code, or email invitation.
-- Returns 'accepted' when the inviter consented (valid code, email
-- invitation addressed to the caller, or the inviter's own pending request);
-- otherwise sends the inviter an ordinary request and returns 'requested'.
CREATE OR REPLACE FUNCTION public.accept_friend_invite(
  p_inviter_id uuid,
  p_invitation_id uuid DEFAULT NULL,
  p_code text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
DECLARE
  me uuid;
  my_email text := private.current_app_user_email();
  consented boolean := false;
  existing public.friendships%ROWTYPE;
BEGIN
  SELECT u.id INTO me FROM public.users u WHERE u.auth_user_id = (SELECT auth.uid()) LIMIT 1;
  IF me IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF p_inviter_id IS NULL OR p_inviter_id = me THEN
    RAISE EXCEPTION 'INVITE_INVALID';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = p_inviter_id AND u.is_active) THEN
    RAISE EXCEPTION 'INVITE_INVALID';
  END IF;

  -- Serialize concurrent accepts for this pair.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    least(me::text, p_inviter_id::text) || ':' || greatest(me::text, p_inviter_id::text), 0));

  IF p_code IS NOT NULL AND EXISTS (
    SELECT 1 FROM private.friend_invite_codes c WHERE c.user_id = p_inviter_id AND c.code = p_code
  ) THEN
    consented := true;
  END IF;

  -- An email invitation from the inviter addressed to the caller's verified
  -- email (the specific one when an id is given).
  IF NOT consented AND my_email IS NOT NULL THEN
    UPDATE public.invitations i
    SET status = 'accepted'
    WHERE (p_invitation_id IS NULL OR i.id = p_invitation_id)
      AND i.inviter_id = p_inviter_id
      AND lower(btrim(i.invitee_email)) = my_email
      AND i.status IN ('pending', 'accepted')
      AND i.expires_at > now();
    consented := FOUND;
  END IF;

  SELECT * INTO existing
  FROM public.friendships f
  WHERE (f.user_id = me AND f.friend_id = p_inviter_id)
     OR (f.user_id = p_inviter_id AND f.friend_id = me)
  ORDER BY f.created_at
  LIMIT 1
  FOR UPDATE;

  IF FOUND AND existing.status = 'accepted' THEN
    RETURN 'accepted';
  END IF;

  -- The inviter already asked to be friends with the caller.
  IF FOUND AND existing.user_id = p_inviter_id AND existing.status IN ('pending', 'declined') THEN
    consented := true;
  END IF;

  IF consented THEN
    IF FOUND THEN
      UPDATE public.friendships SET status = 'accepted' WHERE id = existing.id;
    ELSE
      INSERT INTO public.friendships (user_id, friend_id, status)
      VALUES (p_inviter_id, me, 'accepted');
    END IF;
    RETURN 'accepted';
  END IF;

  IF FOUND THEN
    -- The caller's own earlier request: pending stays pending, declined reopens.
    IF existing.status = 'declined' THEN
      UPDATE public.friendships SET status = 'pending', created_at = now() WHERE id = existing.id;
    END IF;
  ELSE
    INSERT INTO public.friendships (user_id, friend_id, status)
    VALUES (me, p_inviter_id, 'pending');
  END IF;
  RETURN 'requested';
END;
$$;

REVOKE ALL ON FUNCTION public.accept_friend_invite(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_friend_invite(uuid, uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Splits may only name people the expense can involve
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.can_split_with(target_expense_id uuid, target_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.expenses e
    WHERE e.id = target_expense_id
      AND (
        target_user_id = e.paid_by
        OR target_user_id = e.created_by
        OR (e.group_id IS NOT NULL AND EXISTS (
          SELECT 1 FROM public.group_members gm
          WHERE gm.group_id = e.group_id AND gm.user_id = target_user_id
        ))
        OR (e.group_id IS NULL AND EXISTS (
          SELECT 1 FROM public.friendships f
          WHERE f.status = 'accepted'
            AND (
              (f.user_id IN (e.created_by, e.paid_by) AND f.friend_id = target_user_id)
              OR (f.friend_id IN (e.created_by, e.paid_by) AND f.user_id = target_user_id)
            )
        ))
      )
  )
$$;

REVOKE ALL ON FUNCTION private.can_split_with(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_split_with(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS "expense_splits_insert_creator_authenticated" ON public.expense_splits;
CREATE POLICY "expense_splits_insert_creator_authenticated"
ON public.expense_splits
FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.expenses e
    WHERE e.id = expense_splits.expense_id
      AND (private.can_act_as_user(e.created_by::text) OR private.can_act_as_user(e.paid_by::text))
  )
  AND private.can_split_with(expense_id, user_id)
);

DROP POLICY IF EXISTS "expense_splits_update_creator_authenticated" ON public.expense_splits;
CREATE POLICY "expense_splits_update_creator_authenticated"
ON public.expense_splits
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.expenses e
    WHERE e.id = expense_splits.expense_id
      AND (private.can_act_as_user(e.created_by::text) OR private.can_act_as_user(e.paid_by::text))
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.expenses e
    WHERE e.id = expense_splits.expense_id
      AND (private.can_act_as_user(e.created_by::text) OR private.can_act_as_user(e.paid_by::text))
  )
  AND private.can_split_with(expense_id, user_id)
);

-- ---------------------------------------------------------------------------
-- 6. Function privileges
-- ---------------------------------------------------------------------------

-- Supabase grants EXECUTE on public functions to anon and authenticated by
-- default; REVOKE ... FROM PUBLIC does not remove those grants.
REVOKE EXECUTE ON FUNCTION public.delete_account_data(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_account_data(uuid, text) TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_friend_detail_read_model(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_user_activities(integer, integer, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.soft_delete_expense(uuid, text) FROM PUBLIC, anon;

-- Internal / retired read models: only reachable through their wrappers.
REVOKE EXECUTE ON FUNCTION public.get_friend_home_relationships_legacy() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_friend_home_summaries() FROM PUBLIC, anon, authenticated;
