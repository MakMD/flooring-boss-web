BEGIN;

ALTER TABLE public.work_type_templates
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

-- Fail atomically if an existing column has a different definition.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = 'public.work_type_templates'::regclass
      AND a.attname = 'is_archived' AND NOT a.attisdropped
      AND a.atttypid = 'pg_catalog.bool'::regtype
      AND a.attnotnull AND a.attgenerated = ''
      AND pg_catalog.pg_get_expr(d.adbin, d.adrelid) = 'false'
  ) THEN
    RAISE EXCEPTION 'Expected work_type_templates.is_archived to be boolean NOT NULL DEFAULT false.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.require_active_work_type_template()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.work_type_template_id IS NOT DISTINCT FROM OLD.work_type_template_id THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.work_type_template_id IS NOT NULL THEN
    PERFORM 1 FROM public.work_type_templates
      WHERE id = NEW.work_type_template_id AND NOT is_archived
      FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Choose an active work type.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS require_active_work_type_template ON public.work_types;
CREATE TRIGGER require_active_work_type_template
BEFORE INSERT OR UPDATE OF work_type_template_id ON public.work_types
FOR EACH ROW EXECUTE FUNCTION public.require_active_work_type_template();

COMMIT;
