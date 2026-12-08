BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.worker_work_time (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  work_type_id bigint REFERENCES public.work_types(id) ON DELETE SET NULL,
  address_id bigint NOT NULL,
  worker_id uuid NOT NULL,
  worker_name text NOT NULL,
  task_name text NOT NULL,
  work_day date NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  CONSTRAINT worker_work_time_one_per_day UNIQUE (work_type_id, worker_id, work_day),
  CHECK (finished_at IS NULL OR finished_at >= started_at)
);

CREATE INDEX worker_work_time_address_day ON public.worker_work_time (address_id, work_day DESC, id);

ALTER TABLE public.worker_work_time ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.worker_work_time FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.worker_work_time TO authenticated;
CREATE POLICY worker_work_time_read ON public.worker_work_time
  FOR SELECT TO authenticated USING (
    worker_id = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.profiles AS p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin')
  );

CREATE FUNCTION public.record_worker_work_time(target_work bigint, target_day date, action text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  author uuid := auth.uid();
  author_person bigint;
  saved public.worker_work_time;
BEGIN
  author_person := public.worker_report_person(target_work, target_day);
  IF author IS NULL OR author_person IS NULL THEN
    RAISE EXCEPTION 'Work is not assigned to this worker on this date' USING ERRCODE = '42501';
  END IF;

  IF action = 'start' THEN
    INSERT INTO public.worker_work_time (work_type_id, address_id, worker_id, worker_name, task_name, work_day)
    SELECT work.id, work.address_id, author, worker.name,
      coalesce(nullif(btrim(work.custom_name), ''), template.name, 'Завдання'), target_day
    FROM public.work_types AS work
    JOIN public.people AS worker ON worker.id = author_person
    LEFT JOIN public.work_type_templates AS template ON template.id = work.work_type_template_id
    WHERE work.id = target_work
    ON CONFLICT (work_type_id, worker_id, work_day) DO NOTHING
    RETURNING * INTO saved;
  ELSIF action = 'finish' THEN
    UPDATE public.worker_work_time AS entry
    SET finished_at = greatest(clock_timestamp(), entry.started_at)
    WHERE entry.work_type_id = target_work AND entry.worker_id = author
      AND entry.work_day = target_day AND entry.finished_at IS NULL
    RETURNING * INTO saved;
  ELSE
    RAISE EXCEPTION 'Invalid work time action' USING ERRCODE = '22023';
  END IF;

  IF NOT FOUND THEN
    SELECT entry.* INTO saved
    FROM public.worker_work_time AS entry
    WHERE entry.work_type_id = target_work AND entry.worker_id = author AND entry.work_day = target_day;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Start the work before finishing it' USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN jsonb_build_object('started_at', saved.started_at, 'finished_at', saved.finished_at);
END;
$$;

REVOKE ALL ON FUNCTION public.record_worker_work_time(bigint, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_worker_work_time(bigint, date, text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
