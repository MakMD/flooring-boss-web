BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.work_order_scan_details (
  address_id bigint PRIMARY KEY REFERENCES public.addresses(id) ON DELETE CASCADE,
  details jsonb NOT NULL CHECK (
    jsonb_typeof(details) = 'object'
    AND octet_length(details::text) <= 262144
    AND jsonb_typeof(details->'materials') = 'array'
    AND jsonb_typeof(details->'otherTrades') = 'array'
    AND jsonb_typeof(details->'unresolved') = 'array'
    AND details ?& ARRAY['materials', 'otherTrades', 'unresolved']
    AND NOT (details ? 'contacts')
  )
);

ALTER TABLE public.work_order_scan_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.work_order_scan_details FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.work_order_scan_details TO authenticated;

CREATE POLICY work_order_scan_details_admin_read ON public.work_order_scan_details
  FOR SELECT TO authenticated USING ((SELECT flooring_boss_internal.is_current_profile_admin()));
CREATE POLICY work_order_scan_details_admin_insert ON public.work_order_scan_details
  FOR INSERT TO authenticated WITH CHECK (
    (SELECT flooring_boss_internal.is_current_profile_admin()) AND EXISTS (
      SELECT 1 FROM public.addresses AS a
      WHERE a.id = work_order_scan_details.address_id AND a.user_id = (SELECT auth.uid())
        AND a.scan_import_id IS NOT NULL AND a.is_deleted IS FALSE
    )
  );

CREATE FUNCTION public.save_scanned_project_details(
  p_import_id uuid, p_address jsonb, p_work_rows jsonb, p_scan_details jsonb
)
RETURNS TABLE (id bigint, address text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  saved record;
BEGIN
  SELECT result.id, result.address INTO STRICT saved
  FROM public.save_scanned_project(p_import_id, p_address, p_work_rows) AS result;

  INSERT INTO public.work_order_scan_details(address_id, details)
  VALUES (saved.id, p_scan_details)
  ON CONFLICT (address_id) DO NOTHING;

  RETURN QUERY SELECT saved.id, saved.address;
END;
$$;

REVOKE ALL ON FUNCTION public.save_scanned_project_details(uuid, jsonb, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_scanned_project_details(uuid, jsonb, jsonb, jsonb)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
