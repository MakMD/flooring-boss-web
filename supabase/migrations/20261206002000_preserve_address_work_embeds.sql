BEGIN;
SET LOCAL lock_timeout = '5s';

-- The reverse foreign keys made existing addresses(work_types) and
-- work_types(addresses) embeds ambiguous in PostgREST. The service RPCs
-- validate both references and join the linked work to the same address.
ALTER TABLE public.addresses
  DROP CONSTRAINT addresses_source_work_type_id_fkey,
  DROP CONSTRAINT addresses_service_sms_work_id_fkey;

NOTIFY pgrst, 'reload schema';
COMMIT;
