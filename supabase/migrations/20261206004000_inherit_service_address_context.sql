BEGIN;
SET LOCAL lock_timeout = '5s';

-- Store the order context separately from the service appointment. Scalar source
-- IDs keep the existing PostgREST address/work relationships unambiguous.
ALTER TABLE public.addresses
  ADD COLUMN source_address_id bigint,
  ADD COLUMN source_work_order_number text,
  ADD COLUMN source_order_date date;

UPDATE public.addresses AS service
SET source_address_id = origin.id,
    source_work_order_number = origin.work_order_number,
    source_order_date = origin.date,
    planned_sqft = coalesce(service.planned_sqft, origin.planned_sqft),
    ai_translation = coalesce(service.ai_translation, origin.ai_translation)
FROM public.work_types AS work
JOIN public.addresses AS origin ON origin.id = work.address_id
WHERE service.project_type = 'Service' AND service.service_request_id IS NOT NULL
  AND service.source_work_type_id = work.id AND service.is_deleted IS FALSE
  AND origin.project_type = 'Address' AND origin.is_deleted IS FALSE;

CREATE OR REPLACE FUNCTION public.create_service_from_work(
  p_source_work_id bigint,
  p_person_id bigint,
  p_service_date date,
  p_service_time time without time zone,
  p_notes text,
  p_request_id uuid
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO pg_catalog, public, pg_temp
AS $$
DECLARE
  source_work record;
  service_id bigint;
  service_work_id bigint;
  selected_person bigint;
  service_notes text := nullif(btrim(p_notes), '');
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid()) AND profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Only an administrator can create a linked service.' USING ERRCODE = '42501';
  END IF;

  IF p_source_work_id IS NULL OR p_person_id IS NULL OR p_service_date IS NULL
    OR NOT isfinite(p_service_date) OR p_service_time IS NULL OR p_request_id IS NULL
    OR char_length(service_notes) > 2000 THEN
    RAISE EXCEPTION 'The source work, worker, date and time are required. Notes may have up to 2000 characters.'
      USING ERRCODE = '22023';
  END IF;

  SELECT work.id, address.id AS source_address_id, address.address, address.store_id, address.builder_id,
    address.work_order_number, address.date AS order_date, address.planned_sqft, address.ai_translation,
    coalesce(nullif(btrim(work.custom_name), ''), nullif(btrim(template.name), ''), 'Робота') AS name
  INTO source_work
  FROM public.work_types AS work
  JOIN public.addresses AS address ON address.id = work.address_id
  LEFT JOIN public.work_type_templates AS template ON template.id = work.work_type_template_id
  WHERE work.id = p_source_work_id AND address.is_deleted IS FALSE AND address.project_type = 'Address'
  FOR SHARE OF work, address;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The original work is unavailable.' USING ERRCODE = '22023';
  END IF;

  SELECT person.id INTO selected_person
  FROM public.people AS person
  WHERE person.id = p_person_id AND person.status = 'active'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Select an active worker.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.addresses (
    address, store_id, builder_id, date, service_time, project_type, status, is_deleted,
    source_work_type_id, service_request_id, source_address_id,
    source_work_order_number, source_order_date, planned_sqft, ai_translation, notes
  )
  VALUES (
    source_work.address, source_work.store_id, source_work.builder_id, p_service_date, p_service_time,
    'Service', 'In Process', false, source_work.id, p_request_id, source_work.source_address_id,
    source_work.work_order_number, source_work.order_date, source_work.planned_sqft, source_work.ai_translation, service_notes
  )
  ON CONFLICT (service_request_id) DO NOTHING
  RETURNING id INTO service_id;

  IF NOT FOUND THEN
    SELECT service.id INTO service_id
    FROM public.addresses AS service
    JOIN public.work_types AS work ON work.address_id = service.id
    WHERE service.service_request_id = p_request_id
      AND service.source_work_type_id = p_source_work_id
      AND service.is_deleted IS FALSE
      AND service.date = p_service_date
      AND service.service_time::time = p_service_time
      AND work.person_id = p_person_id
      AND work.notes IS NOT DISTINCT FROM service_notes;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This request already created a service with different details. Refresh before retrying.'
        USING ERRCODE = '22023';
    END IF;
    RETURN service_id;
  END IF;

  INSERT INTO public.work_types (address_id, custom_name, person_id, date, notes, payment_amount)
  VALUES (service_id, left('Сервіс · ' || source_work.name, 160), selected_person, p_service_date, service_notes, NULL)
  RETURNING id INTO service_work_id;

  UPDATE public.addresses SET service_sms_work_id = service_work_id WHERE id = service_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not link the service work.' USING ERRCODE = '42501';
  END IF;

  RETURN service_id;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
