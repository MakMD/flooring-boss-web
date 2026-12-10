BEGIN;

CREATE TABLE public.worker_visit_briefs (
  address_id bigint PRIMARY KEY REFERENCES public.addresses(id) ON DELETE CASCADE,
  instructions text,
  plan_paths text[] NOT NULL DEFAULT '{}',
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0)
);

ALTER TABLE public.worker_visit_briefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.worker_visit_briefs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.worker_visit_briefs TO authenticated;
CREATE POLICY worker_visit_briefs_read_admin ON public.worker_visit_briefs
  FOR SELECT TO authenticated USING ((SELECT flooring_boss_internal.is_current_profile_admin()));

CREATE FUNCTION flooring_boss_internal.has_visit_assignment(target_work bigint, target_day date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.work_types AS work
    JOIN public.addresses AS address ON address.id = work.address_id AND address.is_deleted IS FALSE
    JOIN public.people AS person ON person.user_id = (SELECT auth.uid())
    JOIN public.profiles AS profile ON profile.id = person.user_id AND profile.role = 'worker'
    LEFT JOIN public.work_assignments AS period
      ON period.work_type_id = work.id AND period.person_id = person.id AND period.status = 'active'
    WHERE work.id = target_work
      AND (
        (period.id IS NOT NULL AND (target_day IS NULL OR target_day BETWEEN period.start_date AND period.end_date))
        OR (period.id IS NULL AND work.person_id = person.id
          AND coalesce(work.date, address.date) IS NOT NULL
          AND (target_day IS NULL OR target_day = coalesce(work.date, address.date)))
      )
  );
$$;
REVOKE ALL ON FUNCTION flooring_boss_internal.has_visit_assignment(bigint, date) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION flooring_boss_internal.can_read_visit_plan(target_path text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT flooring_boss_internal.is_current_profile_admin() OR EXISTS (
    SELECT 1
    FROM public.worker_visit_briefs AS brief
    JOIN public.work_types AS work ON work.address_id = brief.address_id
    WHERE brief.address_id::text = split_part(target_path, '/', 1)
      AND target_path = ANY(brief.plan_paths)
      AND flooring_boss_internal.has_visit_assignment(work.id, NULL::date)
  );
$$;
REVOKE ALL ON FUNCTION flooring_boss_internal.can_read_visit_plan(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION flooring_boss_internal.can_read_visit_plan(text) TO authenticated;

INSERT INTO storage.buckets (id, name, public, allowed_mime_types)
VALUES ('worker-visit-plans', 'worker-visit-plans', false,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp', 'image/avif']);

-- Existing permissive Storage rules must not grant additional access to this bucket.
CREATE POLICY worker_visit_plans_no_anon ON storage.objects AS RESTRICTIVE
  FOR ALL TO anon USING (bucket_id IS DISTINCT FROM 'worker-visit-plans')
  WITH CHECK (bucket_id IS DISTINCT FROM 'worker-visit-plans');
CREATE POLICY worker_visit_plans_scope_read ON storage.objects AS RESTRICTIVE
  FOR SELECT TO authenticated USING (bucket_id IS DISTINCT FROM 'worker-visit-plans'
    OR flooring_boss_internal.can_read_visit_plan(name));
CREATE POLICY worker_visit_plans_read ON storage.objects
  FOR SELECT TO authenticated USING (bucket_id = 'worker-visit-plans');
CREATE POLICY worker_visit_plans_scope_insert ON storage.objects AS RESTRICTIVE
  FOR INSERT TO authenticated WITH CHECK (bucket_id IS DISTINCT FROM 'worker-visit-plans'
    OR (SELECT flooring_boss_internal.is_current_profile_admin()));
CREATE POLICY worker_visit_plans_scope_update ON storage.objects AS RESTRICTIVE
  FOR UPDATE TO authenticated USING (bucket_id IS DISTINCT FROM 'worker-visit-plans'
    OR (SELECT flooring_boss_internal.is_current_profile_admin()))
  WITH CHECK (bucket_id IS DISTINCT FROM 'worker-visit-plans'
    OR (SELECT flooring_boss_internal.is_current_profile_admin()));
CREATE POLICY worker_visit_plans_scope_delete ON storage.objects AS RESTRICTIVE
  FOR DELETE TO authenticated USING (bucket_id IS DISTINCT FROM 'worker-visit-plans'
    OR (SELECT flooring_boss_internal.is_current_profile_admin()));
CREATE POLICY worker_visit_plans_admin_write ON storage.objects
  FOR ALL TO authenticated USING (bucket_id = 'worker-visit-plans'
    AND (SELECT flooring_boss_internal.is_current_profile_admin()))
  WITH CHECK (bucket_id = 'worker-visit-plans' AND (SELECT flooring_boss_internal.is_current_profile_admin()));

CREATE FUNCTION public.save_worker_visit_brief(target_address bigint, expected_revision integer, brief_instructions text, paths text[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_revision integer;
  normalized_paths text[] := coalesce(paths, '{}'::text[]);
  saved public.worker_visit_briefs;
BEGIN
  IF NOT flooring_boss_internal.is_current_profile_admin() THEN
    RAISE EXCEPTION 'Administrator required' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.addresses AS address
    WHERE address.id = target_address AND address.is_deleted IS FALSE FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Visit unavailable' USING ERRCODE = '22023'; END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(normalized_paths) AS entry(path)
    WHERE entry.path IS NULL OR split_part(entry.path, '/', 1) <> target_address::text
      OR entry.path !~* '^[0-9]+/floor-plan-[a-f0-9-]{36}__[A-Za-z0-9_-]+\.(pdf|jpe?g|png|gif|webp|bmp|avif)$'
      OR NOT EXISTS (
        SELECT 1 FROM storage.objects AS file WHERE file.bucket_id = 'worker-visit-plans' AND file.name = entry.path
      )
  ) THEN
    RAISE EXCEPTION 'Plan must belong to this visit' USING ERRCODE = '22023';
  END IF;

  SELECT revision INTO current_revision FROM public.worker_visit_briefs WHERE address_id = target_address;
  IF coalesce(current_revision, 0) IS DISTINCT FROM expected_revision THEN
    RAISE EXCEPTION 'Visit brief was changed' USING ERRCODE = 'PT409';
  END IF;

  INSERT INTO public.worker_visit_briefs AS previous (address_id, instructions, plan_paths)
  VALUES (target_address, nullif(btrim(brief_instructions), ''), normalized_paths)
  ON CONFLICT (address_id) DO UPDATE SET
    instructions = excluded.instructions, plan_paths = excluded.plan_paths, revision = previous.revision + 1
  RETURNING * INTO saved;
  RETURN to_jsonb(saved);
END;
$$;
REVOKE ALL ON FUNCTION public.save_worker_visit_brief(bigint, integer, text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_worker_visit_brief(bigint, integer, text, text[]) TO authenticated;

CREATE FUNCTION public.get_worker_visit_brief(target_work bigint, target_day date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('instructions', brief.instructions, 'plan_paths', brief.plan_paths)
  FROM public.work_types AS work
  JOIN public.addresses AS address ON address.id = work.address_id AND address.is_deleted IS FALSE
  JOIN public.worker_visit_briefs AS brief ON brief.address_id = address.id
  WHERE work.id = target_work AND target_day IS NOT NULL
    AND (flooring_boss_internal.is_current_profile_admin()
      OR flooring_boss_internal.has_visit_assignment(target_work, target_day));
$$;
REVOKE ALL ON FUNCTION public.get_worker_visit_brief(bigint, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_worker_visit_brief(bigint, date) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
