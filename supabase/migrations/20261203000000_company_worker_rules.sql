BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.company_worker_rules (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 8000),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0)
);

INSERT INTO public.company_worker_rules DEFAULT VALUES;

ALTER TABLE public.company_worker_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_worker_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE (body, revision) ON public.company_worker_rules TO authenticated;

CREATE POLICY company_worker_rules_read ON public.company_worker_rules
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = (SELECT auth.uid()) AND p.role IN ('admin', 'worker')
    )
  );

CREATE POLICY company_worker_rules_admin_update ON public.company_worker_rules
  FOR UPDATE TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin'
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.role = 'admin'
    )
  );

NOTIFY pgrst, 'reload schema';
COMMIT;
