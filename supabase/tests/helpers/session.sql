-- Shared by several suites, which include this file right after BEGIN.

-- Sign in as an auth user; the email claim is left out when not given.
CREATE FUNCTION pg_temp.act_as(auth_id uuid, email text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_strip_nulls(jsonb_build_object('sub', auth_id, 'role', 'authenticated', 'email', email))::text, true);
END;
$$;

-- Expect `stmt` to fail. When expected_message is not null, SQLERRM must equal it.
CREATE FUNCTION pg_temp.expect_error(stmt text, expected_message text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    IF expected_message IS NOT NULL AND SQLERRM IS DISTINCT FROM expected_message THEN
      RAISE EXCEPTION 'Expected %, got %: %', expected_message, SQLERRM, stmt;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Expected failure but statement succeeded: %', stmt;
END;
$$;

GRANT EXECUTE ON FUNCTION pg_temp.act_as(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.expect_error(text, text) TO authenticated;
