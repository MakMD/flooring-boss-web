BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE flooring_boss_internal.test_worker_time_access (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE
);
REVOKE ALL ON flooring_boss_internal.test_worker_time_access FROM PUBLIC, anon, authenticated;
ALTER TABLE flooring_boss_internal.test_worker_time_access ENABLE ROW LEVEL SECURITY;
INSERT INTO flooring_boss_internal.test_worker_time_access(user_id)
SELECT id FROM auth.users WHERE id IN (
 '83353f24-d60e-4756-8f26-46ebf3f87bd0'::uuid,
 'f6cfdcf1-5aba-40ba-9474-a6b821e111b7'::uuid,
 '0655ddd3-d605-4756-929b-dba1f87e99cc'::uuid
);
CREATE FUNCTION public.is_test_worker_time_enabled()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT EXISTS (
   SELECT 1 FROM flooring_boss_internal.test_worker_time_access t
   JOIN public.profiles p ON p.id=t.user_id AND p.role='worker'
   WHERE t.user_id=(SELECT auth.uid())
 );
$$;
REVOKE ALL ON FUNCTION public.is_test_worker_time_enabled() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_test_worker_time_enabled() TO authenticated;
CREATE OR REPLACE FUNCTION public.worker_report_person(target_work bigint, target_day date)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT worker.id
  FROM public.work_types w
  JOIN public.addresses a ON a.id = w.address_id AND a.is_deleted IS FALSE
  JOIN public.people worker ON worker.user_id = (SELECT auth.uid())
  JOIN public.profiles p ON p.id = worker.user_id AND p.role = 'worker'
  LEFT JOIN public.work_assignments ap
    ON ap.work_type_id = w.id AND ap.person_id = worker.id AND ap.status = 'active'
  WHERE w.id = target_work
    AND (target_day <= (statement_timestamp() AT TIME ZONE 'America/Edmonton')::date
      OR public.is_test_worker_time_enabled())
    AND (
      target_day BETWEEN ap.start_date AND ap.end_date
      OR (ap.id IS NULL AND w.person_id = worker.id AND target_day = COALESCE(w.date, a.date))
    )
  ORDER BY worker.id
  LIMIT 1;
$$;
NOTIFY pgrst, 'reload schema';
COMMIT;
