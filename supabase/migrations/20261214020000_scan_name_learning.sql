BEGIN;
SET LOCAL lock_timeout = '5s';
-- Depends on the private inbox recipient check. Only approved replacements are returned to scanners.
CREATE TABLE flooring_boss_internal.scan_name_examples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  source_title text NOT NULL CHECK (char_length(source_title) BETWEEN 3 AND 160),
  replacement text NOT NULL CHECK (char_length(replacement) BETWEEN 3 AND 160),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','active','disabled')),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(fingerprint, replacement),
  CHECK ((source_title || ' ' || replacement) !~ '[$€₴£@<>[:cntrl:]]|[0-9]{3}|[0-9][.,][0-9]|https?://')
);
CREATE UNIQUE INDEX scan_name_one_active ON flooring_boss_internal.scan_name_examples(fingerprint)
  WHERE state = 'active';
ALTER TABLE flooring_boss_internal.scan_name_examples ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON flooring_boss_internal.scan_name_examples FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.suggest_scan_names(import_id uuid, examples jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF flooring_boss_internal.is_current_profile_admin() IS NOT TRUE OR NOT EXISTS (
    SELECT FROM public.addresses a WHERE a.scan_import_id = import_id AND a.is_deleted IS FALSE
  ) THEN RAISE insufficient_privilege; END IF;
  IF jsonb_array_length(examples) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid examples'; END IF;
  INSERT INTO flooring_boss_internal.scan_name_examples(fingerprint,source_title,replacement)
    SELECT x.fingerprint, x.source_title, x.replacement
    FROM jsonb_to_recordset(examples) AS x(fingerprint text,source_title text,replacement text)
    ON CONFLICT (fingerprint,replacement) DO NOTHING;
END;
$$;

CREATE FUNCTION public.match_scan_names(keys_in text[])
RETURNS TABLE(fingerprint text, replacement text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF flooring_boss_internal.is_current_profile_admin() IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  RETURN QUERY SELECT e.fingerprint, e.replacement FROM flooring_boss_internal.scan_name_examples e
    WHERE e.state = 'active' AND e.fingerprint = ANY(keys_in);
END;
$$;

CREATE FUNCTION public.scan_name_inbox(filter_state text, page_number integer DEFAULT 0)
RETURNS TABLE(id uuid, source_title text, replacement text, changed_at timestamptz, current_title text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.is_feedback_recipient() IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  RETURN QUERY SELECT e.id,e.source_title,e.replacement,e.changed_at,a.replacement
    FROM flooring_boss_internal.scan_name_examples e
    LEFT JOIN flooring_boss_internal.scan_name_examples a ON a.fingerprint=e.fingerprint AND a.state='active'
    WHERE e.state=filter_state ORDER BY e.changed_at DESC,e.id LIMIT 21 OFFSET greatest(page_number,0)::bigint*20;
END;
$$;

CREATE FUNCTION public.review_scan_name(example_id uuid, approve boolean, expected_change timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  key_value text;
BEGIN
  IF public.is_feedback_recipient() IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  SELECT fingerprint INTO STRICT key_value FROM flooring_boss_internal.scan_name_examples WHERE id=example_id;
  PERFORM pg_advisory_xact_lock(hashtextextended(key_value,0));
  IF approve THEN
    UPDATE flooring_boss_internal.scan_name_examples SET state='disabled', changed_at=clock_timestamp()
      WHERE fingerprint=key_value AND state='active' AND id<>example_id;
  END IF;
  UPDATE flooring_boss_internal.scan_name_examples
    SET state=CASE WHEN approve THEN 'active' ELSE 'disabled' END, changed_at=clock_timestamp()
    WHERE id=example_id AND changed_at=expected_change;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refresh example' USING ERRCODE='PT409'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.suggest_scan_names(uuid,jsonb), public.match_scan_names(text[]),
  public.scan_name_inbox(text,integer), public.review_scan_name(uuid,boolean,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.suggest_scan_names(uuid,jsonb), public.match_scan_names(text[]),
  public.scan_name_inbox(text,integer), public.review_scan_name(uuid,boolean,timestamptz) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
