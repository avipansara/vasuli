-- First sign-in could not create a profile: "new row violates row-level
-- security policy for table users".
--
-- The app inserts the profile and reads it back in one statement
-- (INSERT ... RETURNING), so the new row must also pass the SELECT policy.
-- can_view_user() looks the row up in public.users, and a STABLE function
-- cannot see a row its own statement is still inserting. Check ownership on
-- the row itself first. This shows nobody anything new: can_view_user()
-- already returns true for your own profile.

DROP POLICY IF EXISTS "users_select_authenticated" ON public.users;
CREATE POLICY "users_select_authenticated"
ON public.users
FOR SELECT
TO authenticated
USING (
  auth_user_id = (SELECT auth.uid())
  OR private.can_view_user(id)
);
