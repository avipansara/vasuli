-- Feedback gains an "other" category, an optional subject, up to three
-- pictures, and the device context the sender is told about before sending.
-- Pictures move from the single screenshot columns into one JSON array so a
-- submission and all of its pictures are written atomically in one insert.

CREATE OR REPLACE FUNCTION private.valid_feedback_pictures(p_pictures jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE picture jsonb; total integer := 0;
BEGIN
  IF jsonb_typeof(p_pictures) <> 'array' OR jsonb_array_length(p_pictures) NOT BETWEEN 1 AND 3 THEN RETURN false; END IF;
  FOR picture IN SELECT value FROM jsonb_array_elements(p_pictures) LOOP
    IF jsonb_typeof(picture) <> 'object'
       OR NOT (picture ->> 'type') IN ('image/jpeg', 'image/png')
       OR jsonb_typeof(picture -> 'data') <> 'string'
       OR length(picture ->> 'data') < 1 THEN
      RETURN false;
    END IF;
    total := total + length(picture ->> 'data');
  END LOOP;
  RETURN total <= 2800000;
END $$;
REVOKE ALL ON FUNCTION private.valid_feedback_pictures(jsonb) FROM PUBLIC, anon, authenticated;

ALTER TABLE public.feedback_submissions
  ADD COLUMN subject text CHECK (subject IS NULL OR char_length(subject) BETWEEN 1 AND 120),
  ADD COLUMN pictures jsonb CHECK (pictures IS NULL OR private.valid_feedback_pictures(pictures)),
  ADD COLUMN device_model text CHECK (device_model IS NULL OR char_length(device_model) BETWEEN 1 AND 80),
  ADD COLUMN os_version text CHECK (os_version IS NULL OR char_length(os_version) BETWEEN 1 AND 40),
  ADD COLUMN locale text CHECK (locale IS NULL OR char_length(locale) BETWEEN 1 AND 35),
  ADD COLUMN source_screen text CHECK (source_screen IS NULL OR source_screen ~ '^[a-z0-9-]{1,40}$'),
  -- Lets the notification email mention pictures without loading them.
  ADD COLUMN picture_count smallint GENERATED ALWAYS AS (COALESCE(jsonb_array_length(pictures), 0)) STORED;

UPDATE public.feedback_submissions
SET pictures = jsonb_build_array(jsonb_build_object('type', screenshot_type, 'data', screenshot_base64))
WHERE screenshot_base64 IS NOT NULL;

ALTER TABLE public.feedback_submissions
  DROP COLUMN screenshot_base64,
  DROP COLUMN screenshot_type;

ALTER TABLE public.feedback_submissions DROP CONSTRAINT feedback_submissions_category_check;
ALTER TABLE public.feedback_submissions
  ADD CONSTRAINT feedback_submissions_category_check CHECK (category IN ('problem', 'idea', 'question', 'other'));
