# Architecture and business rules

## Application and roles

- `src/main.jsx` boots the React 18/Vite SPA. `src/components/App/App.jsx` defines routes and lazy imports. `src/layouts/AuthLayout.jsx` gates the authenticated shell. `src/contexts/AuthContext.jsx` loads the application role from `profiles`. Admin routing uses `src/components/ProtectedRoute/AdminRoute.jsx`. Database authorization is a separate contract.
- Admin routes include `/addresses`, `/address/:addressId`, `/calendar`, `/people`, `/person/:personId/tables/:tableId`, and `/store-invoices/:storeId`. `/worker-portal` is the worker entry. `/worker-view/:personId` is an admin preview of the worker UI. A test of that preview establishes admin behavior only.
- Supabase Auth UUIDs connect to `profiles.id` and `people.user_id`. Legacy work ownership uses `work_types.person_id` and scheduling rows use `work_assignments.person_id`, both identifying the corresponding person. `src/supabaseClient.js` reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Vite variables participate in the browser build.

## Jobs, people, and dates

- `AddressListPage.jsx` and `AddressDetailsPage.jsx` under `src/Pages/` manage addresses and project types. Address details mount `src/components/WorkTypesManager/WorkTypesManager.jsx` and the schedule editor `CrewEditor.jsx`.
- `src/utils/workDetails.js` uses a nonblank `work_types.custom_name` first, then `work_type_templates.name`. The read fallback is specific to the missing `custom_name` column. Address `planned_sqft` is separate from report `completed_sqft` and monetary `payment_amount`. A missing area displays as a dash. An explicit zero is a value.
- `src/Pages/CalendarPage.jsx`, `src/utils/calendarWork.js`, `calendarView.js`, and `workAssignments.js` handle date and worker selection. Active intervals are inclusive. An explicit active period for the primary replaces that worker's legacy calendar date. Removing it restores the legacy date. Use the caller's documented order-date fallback. The admin day plan also retains projects with no work entries on the order day.
- `src/Pages/WorkerPortal.jsx` merges legacy assignments and additional periods. `VITE_ENABLE_CREW_ASSIGNMENTS` gates the additional schedule. Worker colleague names require it and `VITE_ENABLE_WORKER_CALENDAR_TEAMS`. The team RPC supplies names only for shared jobs and overlapping days. Use Calgary/Edmonton business dates in calendar and report boundary cases.
- `src/components/WorkerDailyReport.jsx` and `src/utils/workerDailyReport.js` provide one progress report per worker, job, and assigned day. `VITE_ENABLE_WORKER_DAILY_REPORTS` controls the UI. Progress completion is report data. The legacy completion/status flow remains separate in `WorkerPortal.jsx` and uses `daily_reports`. Preserve older records and behavior when changing either path.

## Billing and files

- `src/services/workTypeService.jsx` owns work-to-worker-invoice synchronization, retry behavior, and deletion cleanup. `src/Pages/PersonTableDetailsPage.jsx` and `StoreInvoiceDetailsPage.jsx` are distinct billing views. The person invoice currently applies conditional 5% holdback and 3% WCB to the subtotal, then conditional 5% GST to the amount after deductions. Treat those as current code behavior. Approval is needed to change financial rules.
- Schedule rows do not create, price, or redate an invoice. Keep legacy primary billing and additional workers' scheduling separate. A report workflow should leave job status and invoicing unchanged.
- `AddressFileGallery.jsx` and `StorageMedia.jsx` under `src/components/`, plus `src/utils/storageReference.js` and `storageUrl.js`, resolve files using a bucket and object key. The private report bucket `worker-daily-photos` is separate from general and scanned attachments. A rendered signed photo proves only that the current session could access it.

## Scanner and repository evidence

- `src/utils/scanFiles.js` prepares browser-selected images/PDFs. `src/Pages/AddressListPage.jsx` maps the `scan-work-order` response into the editable form and uploads originals during save. The Deno handler is `supabase/functions/scan-work-order/index.ts`. `send-whatsapp-notification` is a separate Twilio-related Edge Function.
- Check `package.json`, `vite.config.js`, `vercel.json`, `supabase/config.toml`, `tests/`, `supabase/migrations/` and `docs/`. SQL in `docs/` includes manual proposals and transition scripts. This repository is not a complete production schema export. `LOCAL_REVIEW.md` and `README.md` offer historical context. Prefer current call sites and tests when they diverge.

## Trace a difference between local and hosted behavior

Record the checkout root, branch, short HEAD, changed paths, running Vite root and port. Match the served module to the edited file. Check the effective feature switches for this build and the backend project identity without printing secrets. A localhost URL does not imply a local database. Compare the hosted frontend revision, deployed function and database contracts independently.

For worker issues, identify the signed-in role, target worker, work ID and Alberta day. Follow the same assignment from Calendar through WorkerPortal to the report. An admin opening a profile via People can see controls hidden in a worker session. Check both roles before changing a gate.
