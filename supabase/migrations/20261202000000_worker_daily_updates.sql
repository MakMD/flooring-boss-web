BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.worker_daily_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  work_type_id bigint REFERENCES public.work_types(id) ON DELETE SET NULL,
  address_id bigint NOT NULL,
  worker_id uuid NOT NULL,
  worker_name text NOT NULL,
  task_name text NOT NULL,
  report_day date NOT NULL,
  completed_sqft numeric(10, 2) CHECK (completed_sqft >= 0),
  damage text NOT NULL CHECK (length(damage) <= 2000),
  materials text NOT NULL CHECK (length(materials) <= 2000),
  tools_returned text NOT NULL CHECK (length(tools_returned) <= 2000),
  photo_paths text[] NOT NULL CHECK (cardinality(photo_paths) <= 8),
  revision integer NOT NULL DEFAULT 1,
  CONSTRAINT worker_daily_updates_one_per_day UNIQUE (work_type_id, worker_id, report_day),
  CHECK (completed_sqft IS NOT NULL OR damage <> '' OR materials <> '' OR tools_returned <> '' OR cardinality(photo_paths) > 0)
);

CREATE INDEX worker_daily_updates_address_day
  ON public.worker_daily_updates (address_id, report_day DESC, id);
CREATE INDEX worker_daily_updates_worker_day
  ON public.worker_daily_updates (worker_id, report_day DESC);

ALTER TABLE public.worker_daily_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.worker_daily_updates FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.worker_daily_updates TO authenticated;
CREATE POLICY worker_daily_updates_read ON public.worker_daily_updates
  FOR SELECT TO authenticated USING (
    worker_id = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin')
  );

CREATE FUNCTION public.worker_report_person(target_work bigint, target_day date)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT worker.id
  FROM public.work_types w
  JOIN public.addresses a ON a.id = w.address_id AND a.is_deleted IS FALSE
  JOIN public.people worker ON worker.user_id = (SELECT auth.uid())
  JOIN public.profiles p ON p.id = worker.user_id AND p.role = 'worker'
  LEFT JOIN public.work_assignments ap
    ON ap.work_type_id = w.id AND ap.person_id = worker.id AND ap.status = 'active'
  WHERE w.id = target_work
    AND target_day <= (statement_timestamp() AT TIME ZONE 'America/Edmonton')::date
    AND (
      target_day BETWEEN ap.start_date AND ap.end_date
      OR (ap.id IS NULL AND w.person_id = worker.id AND target_day = COALESCE(w.date, a.date))
    )
  ORDER BY worker.id
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.worker_report_person(bigint, date) FROM PUBLIC, anon, authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('worker-daily-photos', 'worker-daily-photos', false, 8388608,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

CREATE FUNCTION public.can_upload_worker_report_photo(object_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN split_part(object_name, '/', 1) = (SELECT auth.uid())::text
      AND object_name ~ '^[0-9a-f-]{36}/[0-9]{1,19}/[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f-]{36}\.(jpg|png|webp|avif)$'
    THEN public.worker_report_person(split_part(object_name, '/', 2)::bigint, split_part(object_name, '/', 3)::date) IS NOT NULL
    ELSE false
  END;
$$;
REVOKE ALL ON FUNCTION public.can_upload_worker_report_photo(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_upload_worker_report_photo(text) TO authenticated;

-- Restrictive policies also cover any existing permissive Storage policies.
CREATE POLICY worker_daily_photo_scope_read ON storage.objects AS RESTRICTIVE
  FOR SELECT TO authenticated USING (
    bucket_id IS DISTINCT FROM 'worker-daily-photos'
    OR split_part(name, '/', 1) = (SELECT auth.uid())::text
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin')
  );
CREATE POLICY worker_daily_photo_readonly_anon_read ON storage.objects AS RESTRICTIVE
  FOR SELECT TO anon USING (bucket_id IS DISTINCT FROM 'worker-daily-photos');
CREATE POLICY worker_daily_photo_read ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'worker-daily-photos');

CREATE POLICY worker_daily_photo_scope_insert ON storage.objects AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id IS DISTINCT FROM 'worker-daily-photos' OR public.can_upload_worker_report_photo(name)
  );
CREATE POLICY worker_daily_photo_readonly_anon_insert ON storage.objects AS RESTRICTIVE
  FOR INSERT TO anon WITH CHECK (bucket_id IS DISTINCT FROM 'worker-daily-photos');
CREATE POLICY worker_daily_photo_insert ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'worker-daily-photos');

CREATE POLICY worker_daily_photo_no_overwrite ON storage.objects AS RESTRICTIVE
  FOR UPDATE TO PUBLIC USING (bucket_id IS DISTINCT FROM 'worker-daily-photos')
  WITH CHECK (bucket_id IS DISTINCT FROM 'worker-daily-photos');
CREATE POLICY worker_daily_photo_no_delete ON storage.objects AS RESTRICTIVE
  FOR DELETE TO PUBLIC USING (bucket_id IS DISTINCT FROM 'worker-daily-photos');

CREATE FUNCTION public.save_worker_daily_update(target_work bigint, target_day date,
  expected_revision integer, report_sqft numeric, report_damage text, report_materials text,
  report_tools text, report_photos text[])
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  author uuid := auth.uid();
  author_person bigint;
  expected_prefix text;
  saved public.worker_daily_updates;
BEGIN
  author_person := public.worker_report_person(target_work, target_day);
  IF author_person IS NULL THEN
    RAISE EXCEPTION 'No assigned work for this report date' USING ERRCODE = '42501';
  END IF;

  IF expected_revision IS NULL OR expected_revision < 0
    OR (report_sqft IS NOT NULL AND (report_sqft < 0 OR report_sqft > 99999999.99 OR round(report_sqft, 2) <> report_sqft))
    OR report_photos IS NULL OR cardinality(report_photos) > 8 THEN
    RAISE EXCEPTION 'Invalid report values' USING ERRCODE = '22023';
  END IF;
  expected_prefix := author::text || '/' || target_work || '/' || to_char(target_day, 'YYYY-MM-DD') || '/';
  IF EXISTS (
    SELECT 1 FROM unnest(report_photos) AS item(path)
    WHERE item.path IS NULL OR left(item.path, length(expected_prefix)) <> expected_prefix
      OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'worker-daily-photos' AND o.name = item.path)
  ) THEN
    RAISE EXCEPTION 'Invalid report photo' USING ERRCODE = '22023';
  END IF;

  IF expected_revision = 0 THEN
    INSERT INTO public.worker_daily_updates (work_type_id, address_id, worker_id, worker_name,
      task_name, report_day, completed_sqft, damage, materials, tools_returned, photo_paths)
    SELECT w.id, w.address_id, author, worker.name, COALESCE(t.name, 'Завдання'), target_day,
      report_sqft, COALESCE(btrim(report_damage), ''), COALESCE(btrim(report_materials), ''),
      COALESCE(btrim(report_tools), ''), report_photos
    FROM public.work_types w
    JOIN public.people worker ON worker.id = author_person
    LEFT JOIN public.work_type_templates t ON t.id = w.work_type_template_id
    WHERE w.id = target_work
    ON CONFLICT (work_type_id, worker_id, report_day) DO NOTHING
    RETURNING * INTO saved;
  ELSE
    UPDATE public.worker_daily_updates r SET
      completed_sqft = report_sqft, damage = COALESCE(btrim(report_damage), ''),
      materials = COALESCE(btrim(report_materials), ''), tools_returned = COALESCE(btrim(report_tools), ''),
      photo_paths = report_photos, revision = r.revision + 1
    WHERE r.work_type_id = target_work AND r.worker_id = author
      AND r.report_day = target_day AND r.revision = expected_revision
    RETURNING * INTO saved;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The report was changed in another session' USING ERRCODE = '40001';
  END IF;
  RETURN to_jsonb(saved);
END;
$$;
REVOKE ALL ON FUNCTION public.save_worker_daily_update(bigint, date, integer, numeric, text, text, text, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_worker_daily_update(bigint, date, integer, numeric, text, text, text, text[])
  TO authenticated;

COMMIT;
