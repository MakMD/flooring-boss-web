BEGIN;
SET LOCAL lock_timeout = '5s';

-- No direct API access. A single compressed JPEG lives with its report.
CREATE TABLE flooring_boss_internal.admin_feedback (
  id uuid PRIMARY KEY,
  sender uuid NOT NULL,
  sender_email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  photo bytea CHECK (octet_length(photo) BETWEEN 4 AND 614400
    AND substring(photo FROM 1 FOR 3) = decode('ffd8ff','hex'))
);
CREATE INDEX feedback_recent ON flooring_boss_internal.admin_feedback(created_at DESC, id DESC);
CREATE INDEX feedback_rate ON flooring_boss_internal.admin_feedback(sender, created_at);
ALTER TABLE flooring_boss_internal.admin_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON flooring_boss_internal.admin_feedback FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.is_feedback_recipient() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT flooring_boss_internal.is_current_profile_admin() IS TRUE AND EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id = auth.uid()
      AND lower(u.email) = 'myroslav.dzikh@gmail.com'
      AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL
  );
$$;

CREATE FUNCTION public.submit_admin_feedback(request_id uuid, body text, jpeg text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor uuid := auth.uid();
  picture bytea;
  previous flooring_boss_internal.admin_feedback%ROWTYPE;
BEGIN
  IF actor IS NULL OR flooring_boss_internal.is_current_profile_admin() IS NOT TRUE THEN
    RAISE insufficient_privilege;
  END IF;
  IF request_id IS NULL OR body IS NULL OR body !~ '[^[:space:]]'
     OR char_length(body) > 2000 OR octet_length(jpeg) > 819200 THEN
    RAISE EXCEPTION 'Invalid feedback' USING ERRCODE = '22023';
  END IF;
  picture := decode(jpeg, 'base64');
  PERFORM pg_advisory_xact_lock(hashtextextended('feedback:' || actor::text, 0));
  SELECT * INTO previous FROM flooring_boss_internal.admin_feedback WHERE id = request_id;
  IF FOUND THEN
    IF previous.sender <> actor OR previous.message <> body OR previous.photo IS DISTINCT FROM picture THEN
      RAISE EXCEPTION 'Invalid request id' USING ERRCODE = '22023';
    END IF;
    RETURN false;
  END IF;
  IF (SELECT count(*) FROM flooring_boss_internal.admin_feedback
      WHERE sender = actor AND created_at > now() - interval '10 minutes') >= 5 THEN
    RAISE EXCEPTION 'Too many reports' USING ERRCODE = 'PT429';
  END IF;
  INSERT INTO flooring_boss_internal.admin_feedback(id, sender, sender_email, message, photo)
  VALUES (request_id, actor, (SELECT email FROM auth.users WHERE id = actor), body, picture);
  RETURN true;
END;
$$;

CREATE FUNCTION public.feedback_inbox(page_number integer DEFAULT 0)
RETURNS TABLE(id uuid, created_at timestamptz, sender_email text, message text, has_photo boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.is_feedback_recipient() IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  RETURN QUERY SELECT f.id, f.created_at, f.sender_email, f.message, f.photo IS NOT NULL
    FROM flooring_boss_internal.admin_feedback f ORDER BY f.created_at DESC, f.id DESC
    LIMIT 21 OFFSET greatest(page_number, 0)::bigint * 20;
END;
$$;

CREATE FUNCTION public.feedback_photo(report_id uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.is_feedback_recipient() IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  RETURN (SELECT replace(encode(photo, 'base64'), chr(10), '')
    FROM flooring_boss_internal.admin_feedback WHERE id = report_id);
END;
$$;

REVOKE ALL ON FUNCTION public.is_feedback_recipient(), public.submit_admin_feedback(uuid,text,text),
  public.feedback_inbox(integer), public.feedback_photo(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_feedback_recipient(), public.submit_admin_feedback(uuid,text,text),
  public.feedback_inbox(integer), public.feedback_photo(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
