BEGIN;
SET LOCAL lock_timeout = '5s';

-- An authenticated worker can read only display names for overlaps on their own jobs.
CREATE OR REPLACE FUNCTION public.get_worker_calendar_teams(
  target_person bigint, period_start date, period_end date
)
RETURNS TABLE (work_type_id bigint, work_day date, teammates text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH viewer AS (
    SELECT person.id
    FROM public.people person
    JOIN public.profiles profile ON profile.id = (SELECT auth.uid())
    WHERE person.id = target_person
      AND (profile.role = 'admin' OR (profile.role = 'worker' AND person.user_id = profile.id))
      AND period_end - period_start BETWEEN 0 AND 6
  ),
  own_periods AS (
    SELECT assignment.work_type_id, greatest(assignment.start_date, period_start) AS first_day,
      least(assignment.end_date, period_end) AS last_day
    FROM viewer
    JOIN public.work_assignments assignment ON assignment.person_id = viewer.id
    JOIN public.work_types job ON job.id = assignment.work_type_id
    JOIN public.addresses address ON address.id = job.address_id AND address.is_deleted IS FALSE
    WHERE assignment.status = 'active'
      AND assignment.start_date <= period_end AND assignment.end_date >= period_start
    UNION ALL
    SELECT job.id, coalesce(job.date, address.date), coalesce(job.date, address.date)
    FROM viewer
    JOIN public.work_types job ON job.person_id = viewer.id
    JOIN public.addresses address ON address.id = job.address_id AND address.is_deleted IS FALSE
    WHERE coalesce(job.date, address.date) BETWEEN period_start AND period_end
      AND NOT EXISTS (
        SELECT 1 FROM public.work_assignments assignment
        WHERE assignment.work_type_id = job.id AND assignment.person_id = viewer.id
          AND assignment.status = 'active'
      )
  ),
  own_days AS (
    SELECT DISTINCT period.work_type_id, period.first_day + days.offset_days AS work_day
    FROM own_periods period
    CROSS JOIN LATERAL generate_series(0, period.last_day - period.first_day) AS days(offset_days)
  )
  SELECT own.work_type_id, own.work_day, ARRAY(
    SELECT btrim(person.name)
    FROM public.people person
    JOIN (
      SELECT assignment.person_id FROM public.work_assignments assignment
      WHERE assignment.work_type_id = own.work_type_id AND assignment.status = 'active'
        AND own.work_day BETWEEN assignment.start_date AND assignment.end_date
      UNION
      SELECT job.person_id
      FROM public.work_types job JOIN public.addresses address ON address.id = job.address_id
      WHERE job.id = own.work_type_id AND coalesce(job.date, address.date) = own.work_day
        AND NOT EXISTS (
          SELECT 1 FROM public.work_assignments assignment
          WHERE assignment.work_type_id = job.id AND assignment.person_id = job.person_id
            AND assignment.status = 'active'
        )
    ) member ON member.person_id = person.id
    WHERE person.id <> target_person AND nullif(btrim(person.name), '') IS NOT NULL
    ORDER BY btrim(person.name), person.id
  )
  FROM own_days own
  ORDER BY own.work_day, own.work_type_id;
$$;
REVOKE ALL ON FUNCTION public.get_worker_calendar_teams(bigint, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_worker_calendar_teams(bigint, date, date) TO authenticated;

ALTER TABLE public.worker_daily_updates
  ADD COLUMN IF NOT EXISTS work_completed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sqft_note text NOT NULL DEFAULT '' CHECK (length(sqft_note) <= 2000),
  ADD COLUMN IF NOT EXISTS company_tools jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS materials_shortage boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS materials_shortage_note text NOT NULL DEFAULT '' CHECK (length(materials_shortage_note) <= 2000),
  ADD COLUMN IF NOT EXISTS material_photo_paths text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(material_photo_paths) <= 8);

ALTER TABLE public.worker_daily_updates
  DROP CONSTRAINT IF EXISTS worker_daily_updates_check,
  DROP CONSTRAINT IF EXISTS worker_daily_updates_has_content,
  ADD CONSTRAINT worker_daily_updates_has_content CHECK (
    completed_sqft IS NOT NULL OR damage <> '' OR materials <> '' OR tools_returned <> ''
    OR cardinality(photo_paths) > 0 OR work_completed OR sqft_note <> ''
    OR company_tools <> '[]'::jsonb OR materials_shortage OR cardinality(material_photo_paths) > 0
  );

-- Keep the previous RPC callable. The new form uses its own version, and keeps previous photos and notes.
CREATE OR REPLACE FUNCTION public.save_worker_daily_update_v2(
  target_work bigint, target_day date, expected_revision integer, report_data jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  author uuid := auth.uid();
  author_person bigint;
  measured_area numeric;
  done boolean;
  damage_note text;
  area_note text;
  materials_used text;
  shortage boolean;
  shortage_note text;
  tools jsonb;
  material_photos text[];
  photo_prefix text;
  saved public.worker_daily_updates;
BEGIN
  author_person := public.worker_report_person(target_work, target_day);
  IF author_person IS NULL THEN
    RAISE EXCEPTION 'No assigned work for this report date' USING ERRCODE = '42501';
  END IF;

  IF expected_revision IS NULL OR expected_revision < 0
    OR jsonb_typeof(report_data) IS DISTINCT FROM 'object'
    OR jsonb_typeof(report_data->'completed_sqft') NOT IN ('number', 'null')
    OR jsonb_typeof(coalesce(report_data->'company_tools', '[]'::jsonb)) <> 'array'
    OR jsonb_typeof(coalesce(report_data->'material_photo_paths', '[]'::jsonb)) <> 'array'
    OR jsonb_typeof(coalesce(report_data->'work_completed', 'false'::jsonb)) <> 'boolean'
    OR jsonb_typeof(coalesce(report_data->'materials_shortage', 'false'::jsonb)) <> 'boolean' THEN
    RAISE EXCEPTION 'Invalid report values' USING ERRCODE = '22023';
  END IF;

  measured_area := (report_data->>'completed_sqft')::numeric;
  done := coalesce((report_data->>'work_completed')::boolean, false);
  damage_note := btrim(coalesce(report_data->>'damage', ''));
  area_note := btrim(coalesce(report_data->>'sqft_note', ''));
  materials_used := btrim(coalesce(report_data->>'materials', ''));
  shortage := coalesce((report_data->>'materials_shortage')::boolean, false);
  shortage_note := CASE WHEN shortage THEN btrim(coalesce(report_data->>'materials_shortage_note', '')) ELSE '' END;
  tools := coalesce(report_data->'company_tools', '[]'::jsonb);
  material_photos := ARRAY(SELECT jsonb_array_elements_text(coalesce(report_data->'material_photo_paths', '[]'::jsonb)));

  IF (measured_area IS NOT NULL AND (measured_area < 0 OR measured_area > 99999999.99 OR round(measured_area, 2) <> measured_area))
    OR greatest(length(damage_note), length(area_note), length(materials_used), length(shortage_note)) > 2000
    OR (shortage AND shortage_note = '')
    OR jsonb_array_length(tools) > 12
    OR cardinality(material_photos) > 8
    OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(tools) AS item(tool)
      WHERE jsonb_typeof(item.tool) <> 'object'
        OR jsonb_typeof(item.tool->'name') IS DISTINCT FROM 'string'
        OR length(btrim(item.tool->>'name')) NOT BETWEEN 1 AND 120
        OR jsonb_typeof(item.tool->'returned') IS DISTINCT FROM 'boolean'
    ) THEN
    RAISE EXCEPTION 'Invalid report values' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('name', btrim(item.tool->>'name'), 'returned', item.tool->'returned')
    ORDER BY item.ordinality), '[]'::jsonb) INTO tools
  FROM jsonb_array_elements(tools) WITH ORDINALITY AS item(tool, ordinality);

  photo_prefix := author::text || '/' || target_work || '/' || to_char(target_day, 'YYYY-MM-DD') || '/';
  IF EXISTS (
    SELECT 1 FROM unnest(material_photos) AS item(path)
    WHERE item.path IS NULL OR left(item.path, length(photo_prefix)) <> photo_prefix
      OR NOT EXISTS (SELECT 1 FROM storage.objects photo WHERE photo.bucket_id = 'worker-daily-photos' AND photo.name = item.path)
  ) THEN
    RAISE EXCEPTION 'Invalid report photo' USING ERRCODE = '22023';
  END IF;

  IF expected_revision = 0 THEN
    INSERT INTO public.worker_daily_updates (
      work_type_id, address_id, worker_id, worker_name, task_name, report_day,
      completed_sqft, damage, materials, tools_returned, photo_paths, work_completed,
      sqft_note, company_tools, materials_shortage, materials_shortage_note, material_photo_paths
    )
    SELECT job.id, job.address_id, author, person.name, coalesce(template.name, 'Завдання'), target_day,
      measured_area, damage_note, materials_used, '', '{}'::text[], done,
      area_note, tools, shortage, shortage_note, material_photos
    FROM public.work_types job
    JOIN public.people person ON person.id = author_person
    LEFT JOIN public.work_type_templates template ON template.id = job.work_type_template_id
    WHERE job.id = target_work
    ON CONFLICT (work_type_id, worker_id, report_day) DO NOTHING
    RETURNING * INTO saved;
  ELSE
    UPDATE public.worker_daily_updates report SET
      completed_sqft = measured_area, damage = damage_note, materials = materials_used,
      work_completed = done, sqft_note = area_note, company_tools = tools,
      materials_shortage = shortage, materials_shortage_note = shortage_note,
      material_photo_paths = material_photos, revision = report.revision + 1
    WHERE report.work_type_id = target_work AND report.worker_id = author
      AND report.report_day = target_day AND report.revision = expected_revision
    RETURNING * INTO saved;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The report was changed in another session' USING ERRCODE = '40001';
  END IF;
  RETURN to_jsonb(saved);
END;
$$;
REVOKE ALL ON FUNCTION public.save_worker_daily_update_v2(bigint, date, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_worker_daily_update_v2(bigint, date, integer, jsonb) TO authenticated;

COMMIT;
