BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.addresses ADD COLUMN scan_import_id uuid;
CREATE UNIQUE INDEX addresses_scan_import_id_unique
  ON public.addresses (scan_import_id) WHERE scan_import_id IS NOT NULL;

CREATE FUNCTION public.guard_scan_import_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.scan_import_id IS DISTINCT FROM OLD.scan_import_id THEN
      RAISE EXCEPTION 'Scan import key cannot be changed' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.scan_import_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles AS p WHERE p.id = auth.uid() AND p.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Only administrators can set a scan import key' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_scan_import_id() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER addresses_guard_scan_import_id
BEFORE INSERT OR UPDATE OF scan_import_id ON public.addresses
FOR EACH ROW EXECUTE FUNCTION public.guard_scan_import_id();

CREATE FUNCTION public.save_scanned_project(
  p_import_id uuid,
  p_address jsonb,
  p_work_rows jsonb
)
RETURNS TABLE (id bigint, address text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_address public.addresses%ROWTYPE;
  v_saved public.addresses%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles AS p WHERE p.id = v_actor AND p.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Only administrators can save scanned projects' USING ERRCODE = '42501';
  END IF;

  IF p_import_id IS NULL OR jsonb_typeof(p_address) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_work_rows) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid scanned project' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_work_rows) > 250 THEN
    RAISE EXCEPTION 'Too many scanned work rows' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_work_rows) AS row(value)
    WHERE jsonb_typeof(row.value->'name') IS DISTINCT FROM 'string'
      OR char_length(btrim(row.value->>'name')) NOT BETWEEN 1 AND 160
  ) THEN
    RAISE EXCEPTION 'Invalid scanned work name' USING ERRCODE = '22023';
  END IF;

  v_address := jsonb_populate_record(NULL::public.addresses, p_address);
  IF coalesce(btrim(v_address.address), '') = '' OR v_address.date IS NULL
    OR coalesce(v_address.project_type::text, '') NOT IN ('Address', 'Service')
    OR (v_address.project_type = 'Service' AND v_address.service_time IS NULL) THEN
    RAISE EXCEPTION 'Address, project type and date are required. Services also need a time.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.addresses AS a (
    scan_import_id, user_id, address, work_order_number, date,
    total_amount, store_id, builder_id, status, project_type, service_time,
    material_pickup_required, original_photo_url, ai_translation, files, planned_sqft
  ) VALUES (
    p_import_id, v_actor, btrim(v_address.address), v_address.work_order_number, v_address.date,
    v_address.total_amount, v_address.store_id, v_address.builder_id, 'In Process',
    v_address.project_type, CASE WHEN v_address.project_type = 'Service' THEN v_address.service_time END,
    coalesce(v_address.material_pickup_required, false),
    v_address.original_photo_url, v_address.ai_translation, v_address.files, v_address.planned_sqft
  )
  ON CONFLICT (scan_import_id) WHERE scan_import_id IS NOT NULL DO NOTHING
  RETURNING a.* INTO v_saved;

  IF NOT FOUND THEN
    SELECT a.* INTO v_saved FROM public.addresses AS a
    WHERE a.scan_import_id = p_import_id AND a.user_id = v_actor AND NOT a.is_deleted;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Scan import is unavailable' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY SELECT v_saved.id, v_saved.address::text;
    RETURN;
  END IF;

  INSERT INTO public.work_types (
    address_id, work_type_template_id, custom_name, person_id, payment_amount, notes, sq_ft, rate
  )
  SELECT v_saved.id, template.id,
    CASE WHEN template.id IS NULL THEN btrim(r.name) END,
    NULL, r.payment_amount, r.notes, coalesce(r.sq_ft, 0), coalesce(r.rate, 0)
  FROM jsonb_to_recordset(p_work_rows) AS r(name text, payment_amount numeric, notes text, sq_ft numeric, rate numeric)
  LEFT JOIN LATERAL (
    SELECT t.id FROM public.work_type_templates AS t
    WHERE lower(t.name) = lower(btrim(r.name)) AND NOT coalesce(t.is_archived, false)
    ORDER BY t.id LIMIT 1
  ) AS template ON true;

  RETURN QUERY SELECT v_saved.id, v_saved.address::text;
END;
$$;

REVOKE ALL ON FUNCTION public.save_scanned_project(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_scanned_project(uuid, jsonb, jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

