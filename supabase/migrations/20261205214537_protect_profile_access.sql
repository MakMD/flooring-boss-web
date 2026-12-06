BEGIN;
SET LOCAL lock_timeout = '5s';

-- Fail closed if the deployed compatibility mechanisms have drifted.
DO $preflight$
BEGIN
  IF current_user <> (
    SELECT pg_get_userbyid(relowner)
    FROM pg_catalog.pg_class
    WHERE oid = 'public.profiles'::regclass
  ) THEN
    RAISE EXCEPTION 'Run as the owner of public.profiles';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
    WHERE c.oid = 'public.profiles'::regclass
      AND c.relforcerowsecurity
      AND NOT (r.rolbypassrls OR r.rolsuper)
  ) THEN
    RAISE EXCEPTION 'FORCE RLS would prevent the profiles owner from bypassing the admin policy';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.profiles'::regclass
      AND tgname = 'protect_client_profile_identity'
      AND tgfoid = 'public.protect_client_profile_identity()'::regprocedure
      AND tgenabled IN ('O', 'A')
  ) THEN
    RAISE EXCEPTION 'Expected profile identity trigger is missing or inactive';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.daily_reports'::regclass
      AND tgname = 'trigger_notify_admin'
      AND tgfoid = 'public.notify_admin_report()'::regprocedure
      AND tgtype = 5
      AND tgenabled IN ('O', 'A')
  ) THEN
    RAISE EXCEPTION 'Expected daily report notification trigger is missing or inactive';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
      AND policyname <> 'Users can view own profile'
  ) THEN
    RAISE EXCEPTION 'Review additional profiles policies before enabling RLS';
  END IF;
END
$preflight$;

CREATE SCHEMA flooring_boss_internal;
REVOKE ALL ON SCHEMA flooring_boss_internal FROM PUBLIC, anon, authenticated;

-- This zero-argument helper checks only the calling user's role and avoids policy
-- recursion. The schema is private and the helper is referenced by policy OID.
CREATE FUNCTION flooring_boss_internal.is_current_profile_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (SELECT auth.uid()) AND role = 'admin'
  );
$function$;
REVOKE ALL ON FUNCTION flooring_boss_internal.is_current_profile_admin()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION flooring_boss_internal.is_current_profile_admin()
  TO authenticated;

-- Preserve the legacy report notification without exposing admin profiles.
-- Authorization to insert a report still comes from the original table policies.
CREATE FUNCTION flooring_boss_internal.notify_admin_on_daily_report()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  worker_name text;
  project_address text;
BEGIN
  IF TG_RELID <> 'public.daily_reports'::regclass OR TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Unexpected daily report notification trigger context';
  END IF;

  SELECT NULLIF(btrim(concat_ws(' ', first_name, last_name)), '') INTO worker_name
  FROM public.profiles WHERE id = NEW.worker_id;
  SELECT address INTO project_address
  FROM public.addresses WHERE id = NEW.address_id;

  INSERT INTO public.notifications (user_id, title, message, link)
  SELECT id, 'Новий звіт 📸',
    COALESCE(worker_name, 'Працівник') || ' завантажив звіт по об''єкту: ' ||
      COALESCE(NULLIF(btrim(project_address), ''), 'адресу не вказано'),
    '/address/' || NEW.address_id
  FROM public.profiles
  WHERE role = 'admin';

  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION flooring_boss_internal.notify_admin_on_daily_report()
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER trigger_notify_admin
  AFTER INSERT ON public.daily_reports
  FOR EACH ROW EXECUTE FUNCTION flooring_boss_internal.notify_admin_on_daily_report();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY profiles_read_own_or_admin
  ON public.profiles FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT flooring_boss_internal.is_current_profile_admin()));

CREATE POLICY profiles_create_own_worker
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (id = (SELECT auth.uid()) AND role = 'worker');

CREATE POLICY profiles_update_admin
  ON public.profiles FOR UPDATE TO authenticated
  USING ((SELECT flooring_boss_internal.is_current_profile_admin()))
  WITH CHECK ((SELECT flooring_boss_internal.is_current_profile_admin()));

-- Keep SELECT permission for existing public policies that reference profiles.
-- Anonymous callers have no SELECT policy on profiles, so they see zero rows.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT INSERT (id, first_name, last_name, phone, role)
  ON public.profiles TO authenticated;
GRANT UPDATE (first_name, last_name, phone, rate_multiplier, apply_gst, apply_wcb)
  ON public.profiles TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

