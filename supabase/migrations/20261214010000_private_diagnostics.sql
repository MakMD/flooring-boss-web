BEGIN;
SET LOCAL lock_timeout = '5s';

-- Requires 20261214000000_admin_feedback. Never store request bodies or raw exception text.
CREATE TABLE flooring_boss_internal.diagnostics (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor uuid NOT NULL,
  kind text NOT NULL,
  route text NOT NULL,
  scan_id uuid,
  tags text[] NOT NULL,
  metrics jsonb NOT NULL
);
ALTER TABLE flooring_boss_internal.diagnostics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON flooring_boss_internal.diagnostics FROM PUBLIC, anon, authenticated;
CREATE INDEX diagnostics_expiry ON flooring_boss_internal.diagnostics(occurred_at);
CREATE INDEX diagnostics_rate ON flooring_boss_internal.diagnostics(actor, occurred_at);
CREATE INDEX diagnostics_scan ON flooring_boss_internal.diagnostics(scan_id) WHERE scan_id IS NOT NULL;

CREATE FUNCTION public.record_diagnostic(kind_in text, route_in text, scan_in uuid,
  tags_in text[], metrics_in jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor_id uuid := auth.uid();
BEGIN
  IF actor_id IS NULL OR (kind_in <> 'error' AND flooring_boss_internal.is_current_profile_admin() IS NOT TRUE)
    THEN RAISE insufficient_privilege; END IF;
  IF kind_in NOT IN ('error','scan','review','failed','saved','save_failed')
    OR (kind_in = 'error') <> (scan_in IS NULL)
    OR route_in !~ '^[a-z-]{1,32}$'
    OR cardinality(tags_in) > 24 OR array_ndims(tags_in) > 1
    OR EXISTS (SELECT FROM unnest(tags_in) t WHERE t IS NULL OR t !~ '^[A-Za-z][a-zA-Z0-9_-]{0,63}$')
    OR jsonb_typeof(metrics_in) <> 'object' OR pg_column_size(metrics_in) > 2048
    OR EXISTS (SELECT FROM jsonb_each(metrics_in) p WHERE p.key NOT IN
      ('status','line','column','pages','page','ms','labor','materials','unresolved','unknown','attempts',
       'renamed','notes','selection','amount','selected','hints','editedRow','issueRow','width')
      OR jsonb_typeof(p.value) <> 'number' OR p.value::text !~ '^[0-9]{1,9}$')
    THEN RAISE EXCEPTION 'Invalid diagnostic' USING ERRCODE = '22023'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('diagnostic:' || actor_id::text, 0));
  IF (SELECT count(*) FROM flooring_boss_internal.diagnostics
      WHERE actor = actor_id AND occurred_at > now() - interval '1 minute') >= 60 THEN RETURN; END IF;
  INSERT INTO flooring_boss_internal.diagnostics(actor, kind, route, scan_id, tags, metrics)
    VALUES (actor_id, kind_in, route_in, scan_in, tags_in, metrics_in);
  DELETE FROM flooring_boss_internal.diagnostics WHERE seq IN
    (SELECT seq FROM flooring_boss_internal.diagnostics
     WHERE occurred_at < now() - interval '30 days' ORDER BY occurred_at LIMIT 200);
END;
$$;

CREATE FUNCTION public.read_diagnostics(scans boolean, before_seq bigint DEFAULT NULL, attention boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.is_feedback_recipient() IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
  RETURN (
    WITH recent AS (
      SELECT seq, occurred_at, kind, route, scan_id, tags, metrics
      FROM flooring_boss_internal.diagnostics WHERE occurred_at > now() - interval '30 days'
        AND (kind <> 'error') = scans
    ), listed AS (
      SELECT * FROM recent WHERE (before_seq IS NULL OR seq < before_seq)
        AND (NOT attention OR kind IN ('failed','review','save_failed')
             OR (kind = 'saved' AND cardinality(tags) > 0))
      ORDER BY seq DESC LIMIT 31
    ), linked AS (
      SELECT l.*, a.id AS project_id FROM listed l
      LEFT JOIN public.addresses a ON a.scan_import_id = l.scan_id AND a.is_deleted IS FALSE
    ), frequent AS (
      SELECT label, count(*) AS n FROM recent CROSS JOIN LATERAL unnest(tags) label
      WHERE kind IN ('review','failed','save_failed','saved') AND left(label,5) <> 'FORM_'
      GROUP BY label ORDER BY n DESC, label LIMIT 5
    )
    SELECT jsonb_build_object(
      'items', coalesce((SELECT jsonb_agg(l ORDER BY seq DESC) FROM linked l), '[]'),
      'frequent', coalesce((SELECT jsonb_agg(f ORDER BY n DESC,label) FROM frequent f), '[]'),
      'counts', (SELECT jsonb_object_agg(kind,n) FROM (SELECT kind,count(*) n FROM recent GROUP BY kind) totals)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_diagnostic(text,text,uuid,text[],jsonb),
  public.read_diagnostics(boolean,bigint,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_diagnostic(text,text,uuid,text[],jsonb),
  public.read_diagnostics(boolean,bigint,boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
