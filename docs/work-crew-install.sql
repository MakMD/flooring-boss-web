-- Install once on an isolated Supabase first. No legacy data is backfilled.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.work_crews (
  work_type_id bigint PRIMARY KEY REFERENCES public.work_types(id) ON DELETE RESTRICT,
  revision bigint NOT NULL DEFAULT 0
);

CREATE TABLE public.work_assignments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  work_type_id bigint NOT NULL REFERENCES public.work_types(id) ON DELETE RESTRICT,
  person_id bigint NOT NULL REFERENCES public.people(id) ON DELETE RESTRICT,
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (start_date <= end_date),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  closed_at timestamptz
);
CREATE UNIQUE INDEX work_assignments_active_period
  ON public.work_assignments(work_type_id, person_id, start_date, end_date) WHERE status = 'active';
CREATE INDEX work_assignments_person_period
  ON public.work_assignments(person_id, start_date, end_date);

ALTER TABLE public.work_crews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_crews, public.work_assignments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.work_crews, public.work_assignments TO authenticated;

CREATE TABLE public.work_crew_controls (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  writes_enabled boolean NOT NULL DEFAULT false,
  pilot_admin_id uuid,
  CHECK (NOT writes_enabled OR pilot_admin_id IS NOT NULL)
);
INSERT INTO public.work_crew_controls DEFAULT VALUES;
ALTER TABLE public.work_crew_controls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_crew_controls FROM PUBLIC, anon, authenticated;

-- Eligibility records are created only by the work INSERT trigger. They carry no history.
CREATE TABLE public.work_crew_eligible (
  work_type_id bigint PRIMARY KEY REFERENCES public.work_types(id) ON DELETE CASCADE
);
ALTER TABLE public.work_crew_eligible ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_crew_eligible FROM PUBLIC, anon, authenticated;

-- Require the existing app role plus a trusted Auth Admin claim until profiles write grants are audited.
CREATE FUNCTION public.can_manage_work_crews()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((auth.jwt()->'app_metadata'->'crew_admin') = 'true'::jsonb, false)
    AND EXISTS (SELECT 1 FROM public.work_crew_controls WHERE singleton AND pilot_admin_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin');
$$;
REVOKE ALL ON FUNCTION public.can_manage_work_crews() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_work_crews() TO authenticated;

CREATE POLICY crew_admin_read ON public.work_crews FOR SELECT TO authenticated
  USING (public.can_manage_work_crews());
CREATE POLICY crew_admin_read ON public.work_assignments FOR SELECT TO authenticated
  USING (public.can_manage_work_crews());

CREATE FUNCTION public.require_work_crew_writes()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- An operator flip waits for writes already in progress.
  PERFORM 1 FROM public.work_crew_controls WHERE singleton AND writes_enabled FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Crew writes are disabled' USING ERRCODE = '55000';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.require_work_crew_writes() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.mark_new_work_crew_eligible()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.can_manage_work_crews() THEN
    PERFORM 1 FROM public.work_crew_controls
      WHERE singleton AND writes_enabled AND pilot_admin_id = auth.uid() FOR SHARE;
    IF FOUND THEN
      INSERT INTO public.work_crew_eligible(work_type_id) VALUES (NEW.id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_new_work_crew_eligible() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER mark_new_work_crew_eligible AFTER INSERT ON public.work_types
  FOR EACH ROW EXECUTE FUNCTION public.mark_new_work_crew_eligible();

CREATE FUNCTION public.get_work_crew(target_work_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.can_manage_work_crews() THEN
    RAISE EXCEPTION 'Crew admin access required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.work_crew_eligible WHERE work_type_id = target_work_id) THEN
    RAISE EXCEPTION 'Only new pilot work supports crews' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object(
    'revision', coalesce((SELECT revision::text FROM public.work_crews WHERE work_type_id = target_work_id), '0'),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', a.id::text, 'person_id', a.person_id::text, 'start_date', a.start_date,
      'end_date', a.end_date, 'status', a.status
    ) ORDER BY a.id) FROM public.work_assignments a WHERE a.work_type_id = target_work_id), '[]'::jsonb)
  );
END;
$$;

CREATE FUNCTION public.save_work_crew(target_work_id bigint, expected_revision bigint, assignments jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  job_status text;
  current_revision bigint;
BEGIN
  IF NOT public.can_manage_work_crews() THEN
    RAISE EXCEPTION 'Crew admin access required' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_work_crew_writes();
  SELECT status::text INTO STRICT job_status FROM public.work_types WHERE id = target_work_id FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.work_crew_eligible WHERE work_type_id = target_work_id) THEN
    RAISE EXCEPTION 'Only new pilot work supports crews' USING ERRCODE = '22023';
  END IF;
  IF lower(btrim(coalesce(job_status, ''))) IN ('ready', 'completed') THEN
    RAISE EXCEPTION 'Cannot edit a completed work';
  END IF;
  INSERT INTO public.work_crews(work_type_id) VALUES (target_work_id) ON CONFLICT DO NOTHING;
  SELECT revision INTO STRICT current_revision FROM public.work_crews WHERE work_type_id = target_work_id FOR UPDATE;
  IF current_revision IS DISTINCT FROM expected_revision THEN
    RAISE EXCEPTION 'Crew revision conflict' USING ERRCODE = '40001';
  END IF;
  IF jsonb_typeof(assignments) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Expected an array';
  END IF;
  IF jsonb_array_length(assignments) > 50 THEN
    RAISE EXCEPTION 'At most 50 active periods';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(assignments) a(person_id bigint, start_date date, end_date date)
    WHERE a.person_id IS NULL OR a.start_date IS NULL OR a.end_date IS NULL OR a.start_date > a.end_date
  ) OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(assignments) a(person_id bigint, start_date date, end_date date)
    GROUP BY a.person_id, a.start_date, a.end_date HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Invalid or duplicate assignment periods' USING ERRCODE = '22023';
  END IF;

  UPDATE public.work_assignments w SET status = 'cancelled', closed_at = now()
    WHERE w.work_type_id = target_work_id AND w.status = 'active'
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_to_recordset(assignments) a(person_id bigint, start_date date, end_date date)
      WHERE (a.person_id, a.start_date, a.end_date) = (w.person_id, w.start_date, w.end_date)
    );

  INSERT INTO public.work_assignments(work_type_id, person_id, start_date, end_date)
    SELECT target_work_id, a.person_id, a.start_date, a.end_date
    FROM jsonb_to_recordset(assignments) a(person_id bigint, start_date date, end_date date)
    ON CONFLICT (work_type_id, person_id, start_date, end_date) WHERE status = 'active' DO NOTHING;

  UPDATE public.work_crews SET revision = revision + 1 WHERE work_type_id = target_work_id;
END;
$$;

CREATE FUNCTION public.complete_work_assignment(target_assignment_id bigint, expected_revision bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  job_id bigint;
  current_revision bigint;
  job_status text;
BEGIN
  SELECT a.work_type_id INTO job_id
  FROM public.work_assignments a JOIN public.people p ON p.id = a.person_id
  WHERE a.id = target_assignment_id
    AND (public.can_manage_work_crews() OR p.user_id = auth.uid());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_work_crew_writes();
  SELECT status::text INTO STRICT job_status FROM public.work_types WHERE id = job_id FOR UPDATE;
  SELECT revision INTO STRICT current_revision FROM public.work_crews WHERE work_type_id = job_id FOR UPDATE;
  -- Recheck ownership for the actual write after waiting for concurrent operations.
  IF current_revision IS DISTINCT FROM expected_revision THEN
    RAISE EXCEPTION 'Crew revision conflict' USING ERRCODE = '40001';
  END IF;
  IF lower(btrim(coalesce(job_status, ''))) IN ('ready', 'completed') THEN
    RAISE EXCEPTION 'Work is already completed';
  END IF;
  UPDATE public.work_assignments SET status = 'completed', closed_at = now()
    WHERE id = target_assignment_id AND status = 'active'
      AND (public.can_manage_work_crews() OR EXISTS (
        SELECT 1 FROM public.people p
        WHERE p.id = work_assignments.person_id AND p.user_id = auth.uid()
      ));
  IF NOT FOUND THEN RAISE EXCEPTION 'Assignment is no longer active'; END IF;
  UPDATE public.work_crews SET revision = revision + 1 WHERE work_type_id = job_id;
END;
$$;

CREATE FUNCTION public.my_work_assignments()
RETURNS TABLE(id text, revision text, address text, work_name text, start_date date, end_date date, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.id::text, c.revision::text, ad.address::text, t.name::text, a.start_date, a.end_date, a.status
  FROM public.work_assignments a
  JOIN public.work_crews c ON c.work_type_id = a.work_type_id
  JOIN public.people p ON p.id = a.person_id
  JOIN public.work_types w ON w.id = a.work_type_id
  JOIN public.addresses ad ON ad.id = w.address_id
  LEFT JOIN public.work_type_templates t ON t.id = w.work_type_template_id
  WHERE p.user_id = auth.uid() AND ad.is_deleted = false AND a.status <> 'cancelled'
    AND (a.status = 'completed' OR lower(btrim(coalesce(w.status::text, ''))) NOT IN ('ready', 'completed'))
    AND (a.status = 'completed' OR lower(btrim(coalesce(ad.status::text, ''))) NOT IN ('ready', 'completed'))
  ORDER BY a.start_date, a.id;
$$;

-- Preserve legacy assignment/accounting fields even when an older client saves the job.
CREATE FUNCTION public.protect_crew_legacy_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.work_crews WHERE work_type_id = OLD.id) THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT public.can_manage_work_crews() THEN
      RAISE EXCEPTION 'Use individual assignment completion' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_crew_legacy_fields() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER protect_crew_legacy_fields BEFORE UPDATE ON public.work_types
  FOR EACH ROW EXECUTE FUNCTION public.protect_crew_legacy_fields();

-- Block the old invoice-writing Save even if its legacy field values are unchanged.
CREATE FUNCTION public.reject_legacy_save_for_crew()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.work_crews WHERE work_type_id = OLD.id) THEN
    RAISE EXCEPTION 'Use the crew editor. Legacy payment and assignment are locked.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.reject_legacy_save_for_crew() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER reject_legacy_save_for_crew BEFORE UPDATE OF person_id, date, payment_amount ON public.work_types
  FOR EACH ROW EXECUTE FUNCTION public.reject_legacy_save_for_crew();

CREATE FUNCTION public.my_legacy_crew_work_ids()
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT w.id::text
  FROM public.work_types w
  JOIN public.work_crews c ON c.work_type_id = w.id
  JOIN public.people p ON p.id = w.person_id
  WHERE p.user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_legacy_crew_work_ids() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.my_legacy_crew_work_ids() TO authenticated;

REVOKE ALL ON FUNCTION public.get_work_crew(bigint), public.save_work_crew(bigint,bigint,jsonb),
  public.complete_work_assignment(bigint,bigint), public.my_work_assignments() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_work_crew(bigint), public.save_work_crew(bigint,bigint,jsonb),
  public.complete_work_assignment(bigint,bigint), public.my_work_assignments() TO authenticated;
COMMIT;
