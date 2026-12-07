BEGIN;
SET LOCAL lock_timeout = '5s';

-- The existing assignment trigger resolves people, addresses and notifications
-- by name. Scope its compatible path to the linked-service RPC and keep temporary
-- relations behind public. The RPC itself uses schema-qualified relations.
ALTER FUNCTION public.create_service_from_work(bigint, bigint, date, time, text, uuid)
  SET search_path TO pg_catalog, public, pg_temp;

NOTIFY pgrst, 'reload schema';
COMMIT;
