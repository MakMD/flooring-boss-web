-- Freeze simple scheduling edits while leaving the saved schedule readable.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP POLICY IF EXISTS work_schedule_insert ON public.work_assignments;
DROP POLICY IF EXISTS work_schedule_update ON public.work_assignments;
DROP POLICY IF EXISTS work_schedule_delete ON public.work_assignments;
REVOKE INSERT (work_type_id, person_id, start_date, end_date)
  ON public.work_assignments FROM authenticated;
REVOKE UPDATE (start_date, end_date) ON public.work_assignments FROM authenticated;
REVOKE DELETE ON public.work_assignments FROM authenticated;
COMMIT;
