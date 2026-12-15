# Flooring Boss database contracts

## Assignments and billing

- Read `docs/work-assignments-simple.md` with `docs/work-assignments-simple.sql` and `docs/work-assignments-simple-freeze.sql`. The simple path uses `public.work_assignments`, with one active period per job and person in the SQL design. Review the required identity triggers and existing data before proposing changes. The freeze is a write freeze that retains readable schedules.
- The `work-crew-*` documents and SQL include an older pilot path and its retirement. Inspect callers and deployed state before using any of those scripts. Keep the retired write path retired during a simple-schedule rollout.
- Verify the older `work_types.person_id` and `date` flow alongside explicit periods. Additional schedule writes must not mutate old work, primary billing date, invoice totals, or invoices. Compare the existing save path in `src/services/workTypeService.jsx`.

## Reports, Storage, and Auth

- `20261202000000_worker_daily_updates.sql` creates `public.worker_daily_updates`, report eligibility and upload helpers, and policies for the private `worker-daily-photos` bucket. `20261202010000_worker_calendar_teams_and_report_fields.sql` adds structured fields, `get_worker_calendar_teams`, and `save_worker_daily_update_v2`. Both are under `supabase/migrations/`. Verify the checked-out and target version when testing stale-revision handling. Do not assume a particular HTTP status without checking the SQLSTATE and its PostgREST mapping.
- Report photo keys bind author UUID, work ID and report day. In SQL, the assigned worker writes their own report and eligible photo paths. An administrator can read reports and sign photos. An assigned colleague may write their own report and still must not read another worker's report or original photo using their session. Include an unassigned worker and anonymous client when validating denials.
- The worker portal uses the Auth UUID for identity and the numeric person ID for assignment lookup. Check `src/contexts/AuthContext.jsx` and `src/Pages/WorkerPortal.jsx`. `createWorkerAccounts.js` is a privileged account-provisioning script. It performs real Auth and profile-link writes and is unsuitable for routine verification.
- Confirm the report's photo path through owner/admin read, signed download, and denied unauthorized requests with synthetic content. Signed links are short-lived capabilities. Keep them out of logs and test screenshots shared externally.
- Check `supabase/config.toml` and the relevant handler together. `scan-work-order` locally configures gateway JWT verification off and verifies the user in code. The local SMS handler uses a server-side service client and needs explicit authorization review where it is changed. Never use a service-role client as evidence for a worker's permissions.

## Evidence to collect

Show local file names and, if target access is authorized, migration history and relevant policy or function definitions. List which of legacy data, new data, own access, outsider denial, anonymous denial, and retry/rollback cases were exercised. Distinguish defined RLS policies from their environment-specific grants and actual HTTP behavior.

## Diagnose a portal or scan request

Capture the failed operation, sanitized PostgREST code and missing signature or column. Compare migration history with actual columns, function arguments, grants, RLS and bucket policies. Check these files under `supabase/migrations/` as applicable.

| Symptom | Contract to compare |
| --- | --- |
| Start unavailable or wrong day | `20261207000000_worker_work_time.sql`, `20261209000000_test_worker_time_access.sql`. Verify assignment and server date before changing eligibility. |
| 400 on daily reads or missing v3 | `20261208000000_worker_report_photo_comments.sql`. Check photo_comments and save signatures. Only use a compatible v2 path for a known missing contract. Keep unsaved comments visible and recoverable. |
| 404 on get_worker_visit_brief | `20261208010000_worker_visit_briefs.sql`, then `20261208011000_worker_visit_attention.sql` for calendar attention. Check the exact argument names and authenticated role. |
| Missing work_order_scan_details | `20261208012000_work_order_scan_details.sql`. Check table visibility and save_scanned_project_details together before uploading originals. Preserve reviewed edits on failure. |

Distinguish absent objects from stale schema cache, wrong project or denied access. Never treat permission errors as permission to bypass policy. Present the smallest dependency-ordered remedy. Avoid blanket application of pending SQL or migration history repair based only on an HTTP error.
