BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.work_types
  ADD COLUMN custom_name text,
  ALTER COLUMN work_type_template_id DROP NOT NULL,
  ADD CONSTRAINT work_types_custom_name_valid CHECK (
    custom_name IS NULL OR (
      custom_name = btrim(custom_name) AND char_length(custom_name) BETWEEN 1 AND 160
    )
  );

ALTER TABLE public.addresses
  ADD COLUMN planned_sqft numeric(10, 2),
  ADD CONSTRAINT addresses_planned_sqft_nonnegative CHECK (
    planned_sqft IS NULL OR planned_sqft BETWEEN 0 AND 99999999.99
  );

NOTIFY pgrst, 'reload schema';
COMMIT;
