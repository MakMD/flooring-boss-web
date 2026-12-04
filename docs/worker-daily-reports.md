# Worker daily reports

The worker calendar uses Calgary dates. On an assigned day it can show the display names of colleagues on the same job. The address view shows builder instructions and other jobs assigned to that worker on that day. A worker can save one progress report per assigned job and date. The administrator opens reports from the address under **Daily Progress Reports**. The completion checkbox records the worker's progress in the daily report. The existing status and completion form remains available to the main assignee. Saved progress reports leave the work status, estimated quantities and invoices alone.

1. Verify the new migration on a Supabase environment with the existing schedule schema and identity protections. Confirm the worker accounts, address/work ID types, and Storage policies match the target environment.
2. Apply `supabase/migrations/20261202000000_worker_daily_updates.sql` once. It adds the progress-report table, two scoped helpers, a save RPC and a private photo bucket.
3. Apply `supabase/migrations/20261202010000_worker_calendar_teams_and_report_fields.sql`. It adds the scoped calendar roster and the current report fields and API. Earlier report photos and tool notes are preserved.
4. Build with `VITE_ENABLE_WORKER_DAILY_REPORTS=true` for daily reports and `VITE_ENABLE_WORKER_CALENDAR_TEAMS=true` together with `VITE_ENABLE_CREW_ASSIGNMENTS=true` for calendar colleagues. Use two test workers and one admin to check shared and non-shared days, private photo previews, and the administrator's address view.

For a frontend rollback, rebuild with `VITE_ENABLE_WORKER_DAILY_REPORTS=false` and `VITE_ENABLE_WORKER_CALENDAR_TEAMS=false`. The saved reports and photos remain available for a later rollout.
