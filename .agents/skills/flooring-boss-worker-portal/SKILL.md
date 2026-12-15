---
name: flooring-boss-worker-portal
description: Diagnose and verify the Flooring Boss worker portal, кабінет працівника, напарники, worker calendar, start and finish times, photo reports, drafts and house plan publication. Use for differences between People preview and worker sessions.
---

# Worker portal

Start at `src/Pages/WorkerPortal.jsx`. Identify actor, target worker, assigned work and Alberta day. Use synthetic assignments and separate sessions. Check the active build before changing permission or date logic.

## Assignment and time

1. Give A and B the same job with overlapping periods, and C a different job at the same address. Check overlap and a day outside it. Verify `VITE_ENABLE_CREW_ASSIGNMENTS=true`, `VITE_ENABLE_WORKER_CALENDAR_TEAMS` is not false, then `get_worker_calendar_teams`. Show only actual coworkers for that job and day.
2. Open as a worker. Before confirmed start keep the start action and permitted context such as crew, plan and instructions. Keep daily forms, legacy completion and sticky Save hidden. Compare admin preview separately. Check `VITE_ENABLE_WORKER_DAILY_REPORTS` and DEV preview independently.
3. Trace `WorkerWorkTime` to `record_worker_work_time`. Verify persisted start after reload, one timer, finish and repeat click. Switch job and day during a pending response. Scope state by worker/work/day and use distinct component key prefixes. A failed start must not unlock the form.
4. Check Alberta midnight and off-date behavior. Only server-authorized test workers may use an assigned off-date job. Inspect `is_test_worker_time_enabled`. Never infer eligibility from a display name or client flag.
5. Have A finish while B continues. Verify independent times, reports and photos, unchanged shared job and invoice, and denied access for C. Check the additional scheduleOnly worker can use personal reports without legacy completion.

## Reports and plans

- Trace `src/components/WorkerDailyReport.jsx`. Exercise damage, tools and materials with distinct comments. Remove a middle photo, retry a failed save, refresh a draft and handle a stale revision. Check each comment against its photo, flag missing local files and confirm success only after persistence.
- Trace `src/utils/filePresentation.js` and `src/components/WorkerVisitBriefEditor.jsx`. Try multiple PDFs and images, the 20 MiB per-file limit and an invalid file. Verify floor-plan-UUID__ naming, address files in material-photos, separation from ordinary files and read-only inherited service plans.
- Test explicit publication via `save_worker_visit_brief` and private worker-visit-plans copy. In the assigned session load `get_worker_visit_brief` and open the signed file. Verify outsider denial and fresh link denial after unpublishing. Existing signed links can remain valid until expiry. Deleting an original is a separate operation.
- Report which paths were exercised with mocks, database simulation or independent authenticated sessions. Do not infer hosted behavior from local previews.
