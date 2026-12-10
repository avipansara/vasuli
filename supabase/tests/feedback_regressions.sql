-- Run after the feedback migration on a disposable local database.
BEGIN;
DO $$
DECLARE i integer; wakeup uuid := gen_random_uuid();
BEGIN
  IF has_table_privilege('anon', 'public.feedback_submissions', 'SELECT') OR
     has_table_privilege('authenticated', 'public.feedback_submissions', 'SELECT') OR
     has_table_privilege('authenticated', 'public.feedback_submissions', 'INSERT') OR
     has_function_privilege('authenticated', 'public.reserve_feedback_submission(uuid)', 'EXECUTE') OR
     has_function_privilege('authenticated', 'public.consume_feedback_worker_wakeup(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Feedback is accessible to untrusted users';
  END IF;
  FOR i IN 1..10 LOOP
    IF NOT public.reserve_feedback_submission('17c3b003-67cc-4825-bd72-ef4f47f7479c') THEN RAISE EXCEPTION 'Valid submission was rate limited'; END IF;
  END LOOP;
  IF public.reserve_feedback_submission('17c3b003-67cc-4825-bd72-ef4f47f7479c') THEN RAISE EXCEPTION 'Rate limit was not enforced'; END IF;
  INSERT INTO private.feedback_worker_wakeups(id) VALUES (wakeup);
  IF NOT public.consume_feedback_worker_wakeup(wakeup) OR public.consume_feedback_worker_wakeup(wakeup) THEN RAISE EXCEPTION 'Wake-up was not single-use'; END IF;
  INSERT INTO public.feedback_submissions(id, category, message, platform, app_version, pictures, created_at)
  VALUES ('9fdb8330-0830-435a-9ac4-a5666d48d032', 'problem', 'test', 'ios', '1', '[{"type":"image/png","data":"iVBORw0KGgo="}]', now() - interval '1 year 1 day');
  IF (SELECT picture_count FROM public.feedback_submissions WHERE id = '9fdb8330-0830-435a-9ac4-a5666d48d032') <> 1 THEN RAISE EXCEPTION 'Picture count was not derived'; END IF;
  INSERT INTO public.feedback_submissions(id, category, subject, message, platform, app_version, source_screen)
  VALUES ('2f1b0f4e-7f53-4b55-9a39-4c0e3b6f1a10', 'other', 'Subject', 'test', 'android', '1', 'profile');
  BEGIN
    INSERT INTO public.feedback_submissions(id, category, message, platform, app_version, pictures)
    VALUES ('c0a8f0c2-38c4-4a3e-9f0b-0e5d1d7d2c11', 'idea', 'test', 'ios', '1', '[{"type":"image/gif","data":"R0lG"}]');
    RAISE EXCEPTION 'Unsupported picture type was stored';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO public.feedback_submissions(id, category, message, platform, app_version, pictures)
    VALUES ('c0a8f0c2-38c4-4a3e-9f0b-0e5d1d7d2c12', 'idea', 'test', 'ios', '1', '[{"type":"image/png","data":"a"},{"type":"image/png","data":"a"},{"type":"image/png","data":"a"},{"type":"image/png","data":"a"}]');
    RAISE EXCEPTION 'More than three pictures were stored';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  DELETE FROM public.feedback_submissions WHERE created_at < now() - interval '1 year';
  IF EXISTS (SELECT 1 FROM public.feedback_submissions WHERE id = '9fdb8330-0830-435a-9ac4-a5666d48d032') THEN RAISE EXCEPTION 'Expired feedback was not deleted'; END IF;
END $$;
ROLLBACK;
