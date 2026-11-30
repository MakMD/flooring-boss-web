-- DRAFT. Outside supabase/migrations to avoid accidental deployment.
-- Apply only to a disposable database after reviewing the real schema.
BEGIN;

-- Explicit source of truth. Existing rows continue to use person_id and date.
ALTER TABLE public.work_types
  ADD COLUMN assignment_mode text NOT NULL DEFAULT 'legacy'
  CHECK (assignment_mode IN ('legacy', 'crew'));

-- Derive reference types from the schema rather than assuming integer or UUID.
DO $draft$
DECLARE
  work_id_type text;
  person_id_type text;
BEGIN
  SELECT pg_catalog.format_type(atttypid, atttypmod) INTO STRICT work_id_type
    FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.work_types'::regclass
      AND attname = 'id' AND NOT attisdropped;
  SELECT pg_catalog.format_type(atttypid, atttypmod) INTO STRICT person_id_type
    FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.people'::regclass
      AND attname = 'id' AND NOT attisdropped;

  EXECUTE format($ddl$
    CREATE TABLE public.work_assignments (
      work_type_id %s NOT NULL REFERENCES public.work_types(id) ON DELETE RESTRICT,
      person_id %s NOT NULL REFERENCES public.people(id) ON DELETE RESTRICT,
      start_date date NOT NULL,
      end_date date NOT NULL,
      status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
      PRIMARY KEY (work_type_id, person_id),
      CHECK (start_date <= end_date)
    )
  $ddl$, work_id_type, person_id_type);
END;
$draft$;

CREATE INDEX work_assignments_person_dates_idx
  ON public.work_assignments (person_id, start_date, end_date);
ALTER TABLE public.work_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.work_assignments FROM PUBLIC, anon, authenticated;

-- Verify ownership of people.user_id in the target deployment before granting access.
CREATE SCHEMA crew_private;
REVOKE ALL ON SCHEMA crew_private FROM PUBLIC;
GRANT USAGE ON SCHEMA crew_private TO authenticated;

CREATE FUNCTION crew_private.my_person_id_matches(candidate_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.people p
    WHERE p.id::text = candidate_id AND p.user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION crew_private.my_person_id_matches(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crew_private.my_person_id_matches(text) TO authenticated;

GRANT SELECT, UPDATE (status) ON public.work_assignments TO authenticated;
CREATE POLICY workers_read_own_assignment
  ON public.work_assignments FOR SELECT TO authenticated
  USING (crew_private.my_person_id_matches(person_id::text));

CREATE POLICY workers_complete_own_assignment
  ON public.work_assignments FOR UPDATE TO authenticated
  USING (status = 'active' AND crew_private.my_person_id_matches(person_id::text))
  WITH CHECK (status = 'completed' AND crew_private.my_person_id_matches(person_id::text));

COMMIT;
