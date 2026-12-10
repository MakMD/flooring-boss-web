BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.get_worker_visit_attention(target_day date)
RETURNS TABLE (address_id bigint, address text, missing_report_count integer, sms_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH missing_reports AS (
    SELECT log.address_id, count(*)::integer AS missing_report_count
    FROM public.worker_work_time AS log
    JOIN public.work_types AS work ON work.id = log.work_type_id AND work.address_id = log.address_id
    WHERE log.work_day = target_day AND log.finished_at IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.worker_daily_updates AS report
        WHERE report.work_type_id = log.work_type_id AND report.worker_id = log.worker_id
          AND report.report_day = log.work_day
      )
    GROUP BY log.address_id
  ), sms_issues AS (
    SELECT visit.id AS address_id, dispatch.status
    FROM public.addresses AS visit
    JOIN public.service_sms_dispatches AS dispatch ON dispatch.service_address_id = visit.id
    WHERE visit.date = target_day AND visit.project_type = 'Service' AND visit.is_deleted IS FALSE
      AND (dispatch.status IN ('rejected', 'uncertain')
        OR (dispatch.status = 'started' AND dispatch.attempted_at < statement_timestamp() - interval '5 minutes'))
  )
  SELECT visit.id, visit.address::text, coalesce(missing.missing_report_count, 0), sms.status
  FROM missing_reports AS missing
  FULL JOIN sms_issues AS sms USING (address_id)
  JOIN public.addresses AS visit ON visit.id = coalesce(missing.address_id, sms.address_id)
  WHERE (SELECT flooring_boss_internal.is_current_profile_admin()) AND visit.is_deleted IS FALSE
  ORDER BY visit.address, visit.id;
$$;
REVOKE ALL ON FUNCTION public.get_worker_visit_attention(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_worker_visit_attention(date) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
