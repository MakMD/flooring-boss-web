BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.service_sms_dispatches (
  service_address_id bigint PRIMARY KEY REFERENCES public.addresses(id) ON DELETE CASCADE,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'accepted', 'rejected', 'uncertain')),
  provider_message_id text
);

ALTER TABLE public.service_sms_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.service_sms_dispatches FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.service_sms_dispatches TO service_role;

CREATE FUNCTION public.claim_service_sms(p_service_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  visit record;
BEGIN
  SELECT service.address, service.date AS visit_date, service.service_time::time AS visit_time,
    person.name, nullif(btrim(person.phone), '') AS phone
  INTO visit
  FROM public.addresses AS service
  JOIN public.work_types AS work ON work.id = service.service_sms_work_id AND work.address_id = service.id
  JOIN public.people AS person ON person.id = work.person_id AND person.status = 'active'
  WHERE service.id = p_service_id AND service.project_type = 'Service'
    AND service.service_request_id IS NOT NULL AND service.is_deleted IS FALSE
  FOR SHARE OF service, work, person;

  IF NOT FOUND OR visit.visit_date IS NULL OR visit.visit_time IS NULL THEN
    RETURN jsonb_build_object('status', 'unavailable');
  END IF;

  IF visit.visit_date < (now() AT TIME ZONE 'America/Edmonton')::date THEN
    RETURN jsonb_build_object('status', 'past');
  END IF;

  IF visit.phone IS NULL THEN
    RETURN jsonb_build_object('status', 'missing_phone');
  END IF;

  INSERT INTO public.service_sms_dispatches (service_address_id) VALUES (p_service_id)
  ON CONFLICT (service_address_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'already_attempted');
  END IF;

  RETURN jsonb_build_object(
    'status', 'claimed', 'phone', visit.phone, 'workerName', visit.name,
    'address', visit.address, 'date', visit.visit_date, 'time', to_char(visit.visit_time, 'HH24:MI')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_service_sms(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_service_sms(bigint) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
