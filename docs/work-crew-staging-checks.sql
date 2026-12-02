-- Read-only metadata checks for an isolated staging instance.
-- A column privilege can come from a table grant. Evaluate the corresponding RLS,
-- table owner, triggers and any SECURITY DEFINER writers before accepting a result.
BEGIN READ ONLY;
SELECT r.role_name, n.relname, a.attname,
       has_column_privilege(r.role_name, n.oid, a.attnum, 'INSERT') AS can_insert,
       has_column_privilege(r.role_name, n.oid, a.attnum, 'UPDATE') AS can_update,
       n.relrowsecurity, n.relforcerowsecurity
FROM (VALUES ('anon'), ('authenticated'), ('service_role')) r(role_name)
CROSS JOIN pg_class n JOIN pg_attribute a ON a.attrelid = n.oid
WHERE n.relnamespace = 'public'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped
  AND (n.relname, a.attname) IN (('people','user_id'), ('profiles','role'))
ORDER BY 1, 2;

SELECT tablename, policyname, roles, cmd, qual, with_check FROM pg_policies
WHERE schemaname = 'public' AND tablename IN (
  'people', 'profiles', 'work_types', 'work_assignments', 'work_crews', 'work_crew_controls'
) ORDER BY tablename, policyname;

SELECT p.oid::regprocedure AS rpc, p.prosecdef,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS client_can_execute
FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
  AND p.proname IN ('get_work_crew', 'save_work_crew',
    'complete_work_assignment', 'require_work_crew_writes', 'can_manage_work_crews',
    'my_work_assignments', 'my_legacy_crew_work_ids', 'protect_crew_legacy_fields');

SELECT r.role_name, t.table_name, p.privilege,
       has_table_privilege(r.role_name, 'public.' || t.table_name, p.privilege) AS granted
FROM (VALUES ('anon'), ('authenticated')) r(role_name)
CROSS JOIN (VALUES ('work_crews'), ('work_assignments'), ('work_crew_controls'), ('work_crew_eligible')) t(table_name)
CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(privilege);

SELECT c.oid::regclass AS target, t.tgname, pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
WHERE NOT t.tgisinternal AND c.oid IN ('public.people'::regclass, 'public.profiles'::regclass);
ROLLBACK;

-- Behavioral scenarios (staging only, psql). Set these fixture IDs first:
-- stranger_uuid: ordinary user, owner_uuid: worker assigned below,
-- admin_uuid: profiles admin with trusted claim, assignment_id: active assigned period,
-- absent_id: nonexistent assignment, work_id: a crew work, revision: its current revision.
-- Also use real staging JWTs/roles through PostgREST to verify effective API behavior.
BEGIN;
SELECT set_config('test.assignment', :'assignment_id', true),
       set_config('test.absent', :'absent_id', true),
       set_config('test.work', :'work_id', true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
  jsonb_build_object('sub', :'stranger_uuid', 'role', 'authenticated')::text, true);
DO $test$
DECLARE candidate bigint;
BEGIN
  BEGIN
    PERFORM public.get_work_crew(current_setting('test.work')::bigint);
    RAISE EXCEPTION 'Probe unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'Crew admin access required' THEN RAISE; END IF;
  END;
  FOREACH candidate IN ARRAY ARRAY[current_setting('test.assignment')::bigint, current_setting('test.absent')::bigint] LOOP
    BEGIN
      PERFORM public.complete_work_assignment(candidate, 0);
      RAISE EXCEPTION 'Completion unexpectedly allowed';
    EXCEPTION WHEN insufficient_privilege THEN
      IF SQLERRM <> 'Assignment unavailable' THEN RAISE; END IF;
    END;
  END LOOP;
END;
$test$;
ROLLBACK;

-- Concurrency, isolated fixtures only. Enable work_crew_controls.writes_enabled as DB
-- operator, capture revision and keep the original fixture payload before testing.
-- In two psql sessions, establish authenticated admin claims as above, with
-- app_metadata={"crew_admin":true}. Begin both transactions.
-- A: SELECT public.save_work_crew(:work_id, :revision, :'fixture_payload'::jsonb);
-- Hold A open. B: same call with the SAME revision and a distinct allowed payload.
-- Commit A. B must fail with 40001; ROLLBACK B. Verify only A's payload persisted.
-- Repeat save vs complete (same revision) in both orders and inspect history.
-- Repeat with the operator disabling writes while A holds the latch: the operator
-- waits for A, then new saves/completions fail with 55000. Reads remain available.
-- While A holds work locks, stranger completion must return 42501 without waiting.
-- Run actual staging attempts for people.user_id and profiles.role INSERT/UPDATE
-- using synthetic accounts through PostgREST. Include self and other rows, explicit
-- role at profile creation, user_metadata vs app_metadata, and revoke + JWT refresh.
