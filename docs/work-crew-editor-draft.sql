-- DRAFT. Requires work-assignments-draft.sql. Review on disposable Supabase first.
-- Assign app_metadata.crew_admin only through a trusted server/admin process.
BEGIN;
CREATE POLICY crew_admin_read ON public.work_assignments FOR SELECT TO authenticated
  USING ((auth.jwt() -> 'app_metadata' -> 'crew_admin') = 'true'::jsonb);

CREATE OR REPLACE FUNCTION public.save_work_crew(target_work_id text, assignments jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target_id public.work_types.id%TYPE;
  locked_work public.work_types%ROWTYPE;
BEGIN
  IF (auth.jwt() -> 'app_metadata' -> 'crew_admin') IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'Crew admin access required' USING ERRCODE = '42501';
  END IF;
  target_id := target_work_id;
  SELECT * INTO STRICT locked_work FROM public.work_types WHERE id = target_id FOR UPDATE;
  IF lower(btrim(coalesce(locked_work.status::text, ''))) IN ('ready', 'completed') THEN
    RAISE EXCEPTION 'Cannot edit the crew of completed work';
  END IF;
  IF jsonb_typeof(assignments) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Expected an assignment array';
  END IF;
  IF jsonb_array_length(assignments) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Expected 1 to 50 assignments';
  END IF;
  PERFORM 1 FROM public.work_assignments WHERE work_type_id = target_id FOR UPDATE;
  INSERT INTO public.work_assignments(work_type_id, person_id, start_date, end_date)
    SELECT target_id, a.person_id, a.start_date, a.end_date
    FROM jsonb_populate_recordset(NULL::public.work_assignments, assignments) a
    ON CONFLICT (work_type_id, person_id) DO UPDATE
    SET start_date = excluded.start_date, end_date = excluded.end_date
    WHERE work_assignments.status = 'active';

  DELETE FROM public.work_assignments w
    WHERE w.work_type_id = target_id AND w.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_populate_recordset(NULL::public.work_assignments, assignments) a
        WHERE a.person_id = w.person_id
      );
  -- Preserve the legacy worker/date/payment fields and existing invoice.
  UPDATE public.work_types SET assignment_mode = 'crew' WHERE id = target_id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_work_crew(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_work_crew(text, jsonb) TO authenticated;
COMMIT;
