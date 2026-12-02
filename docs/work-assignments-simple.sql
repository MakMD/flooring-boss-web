-- One-time addition to the installed crew schema. Keep legacy crew writes off.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $check$
BEGIN
  PERFORM 1 FROM public.work_crew_controls WHERE singleton AND NOT writes_enabled FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Disable legacy crew writes before applying this migration';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.profiles'::regclass
      AND tgname = 'protect_client_profile_identity' AND tgenabled IN ('O', 'A')
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.people'::regclass
      AND tgname = 'protect_client_people_identity' AND tgenabled IN ('O', 'A')
  ) THEN
    RAISE EXCEPTION 'Install the client identity protections before enabling scheduling';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.work_assignments
    WHERE status = 'active'
    GROUP BY work_type_id, person_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Multiple active periods already exist for a worker on a job; review before migrating';
  END IF;
END;
$check$;

CREATE UNIQUE INDEX IF NOT EXISTS work_assignments_one_active_per_worker
  ON public.work_assignments (work_type_id, person_id)
  WHERE status = 'active';

GRANT INSERT (work_type_id, person_id, start_date, end_date)
  ON public.work_assignments TO authenticated;
GRANT UPDATE (start_date, end_date) ON public.work_assignments TO authenticated;
GRANT DELETE ON public.work_assignments TO authenticated;

DROP POLICY IF EXISTS work_schedule_read ON public.work_assignments;
CREATE POLICY work_schedule_read ON public.work_assignments
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin')
    OR (status = 'active' AND EXISTS (
      SELECT 1 FROM public.people p
      WHERE p.id = work_assignments.person_id AND p.user_id = (SELECT auth.uid())
    ))
  );

DROP POLICY IF EXISTS work_schedule_insert ON public.work_assignments;
CREATE POLICY work_schedule_insert ON public.work_assignments
  FOR INSERT TO authenticated WITH CHECK (
    status = 'active'
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin')
  );

DROP POLICY IF EXISTS work_schedule_update ON public.work_assignments;
CREATE POLICY work_schedule_update ON public.work_assignments
  FOR UPDATE TO authenticated USING (
    status = 'active'
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin')
  ) WITH CHECK (
    status = 'active'
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin')
  );

DROP POLICY IF EXISTS work_schedule_delete ON public.work_assignments;
CREATE POLICY work_schedule_delete ON public.work_assignments
  FOR DELETE TO authenticated USING (
    status = 'active'
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin')
  );

COMMIT;
