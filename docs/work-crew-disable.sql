BEGIN;
SET LOCAL lock_timeout = '5s';
UPDATE public.work_crew_controls
SET writes_enabled = false
WHERE singleton = true
RETURNING writes_enabled;
COMMIT;
