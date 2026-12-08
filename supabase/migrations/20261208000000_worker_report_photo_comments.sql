BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.worker_daily_updates
  ADD COLUMN photo_comments jsonb NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(photo_comments) = 'object');

CREATE FUNCTION public.save_worker_daily_update_v3(
  target_work bigint, target_day date, expected_revision integer, report_data jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  saved jsonb;
  comments jsonb := coalesce(report_data->'photo_comments', '{}'::jsonb);
BEGIN
  IF jsonb_typeof(comments) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid photo comments' USING ERRCODE = '22023';
  END IF;

  saved := public.save_worker_daily_update_v2(target_work, target_day, expected_revision, report_data);

  IF EXISTS (
    SELECT 1 FROM jsonb_each(comments) AS item(path, comment)
    WHERE NOT ((saved->'material_photo_paths') ? item.path)
      OR jsonb_typeof(item.comment) <> 'string'
      OR length(item.comment #>> '{}') > 500
  ) THEN
    RAISE EXCEPTION 'Invalid photo comments' USING ERRCODE = '22023';
  END IF;

  UPDATE public.worker_daily_updates AS report
  SET photo_comments = comments
  WHERE report.id = (saved->>'id')::uuid AND report.worker_id = auth.uid()
  RETURNING to_jsonb(report) INTO saved;
  RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.save_worker_daily_update_v3(bigint, date, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_worker_daily_update_v3(bigint, date, integer, jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
