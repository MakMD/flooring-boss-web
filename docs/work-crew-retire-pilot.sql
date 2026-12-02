-- Retire the old pilot write path before using the simple scheduling editor.
-- Keep assignment data, identity protections and the old read paths.
BEGIN;
SET LOCAL lock_timeout = '5s';

LOCK TABLE public.work_types IN SHARE ROW EXCLUSIVE MODE;

DO $retire$
BEGIN
  UPDATE public.work_crew_controls
  SET writes_enabled = false
  WHERE singleton;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Crew control row missing; no changes applied';
  END IF;

  ALTER TABLE public.work_types DISABLE TRIGGER mark_new_work_crew_eligible;

  -- If an old job was converted, keep the safeguards protecting its invoice.
  IF NOT EXISTS (SELECT 1 FROM public.work_crews) THEN
    ALTER TABLE public.work_types DISABLE TRIGGER protect_crew_legacy_fields;
    ALTER TABLE public.work_types DISABLE TRIGGER reject_legacy_save_for_crew;
  END IF;
END;
$retire$;

REVOKE EXECUTE ON FUNCTION
  public.save_work_crew(bigint, bigint, jsonb),
  public.complete_work_assignment(bigint, bigint)
FROM PUBLIC, anon, authenticated;

COMMIT;

SELECT c.writes_enabled AS old_writes_enabled,
       (SELECT count(*) FROM public.work_crews) AS old_crew_jobs,
       (SELECT count(*) FROM public.work_assignments) AS saved_assignment_rows,
       has_function_privilege(
         'authenticated', 'public.save_work_crew(bigint,bigint,jsonb)', 'EXECUTE'
       ) AS old_save_allowed,
       has_function_privilege(
         'authenticated', 'public.complete_work_assignment(bigint,bigint)', 'EXECUTE'
       ) AS old_complete_allowed
FROM public.work_crew_controls c
WHERE c.singleton;
