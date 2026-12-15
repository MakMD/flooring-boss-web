# Browser scenarios

## Start the synthetic calendar

From the repository root, run `npm run dev -- --config tests/calendar/vite.config.mjs`. With the checked-in config, visit `http://localhost:5176/tests/calendar/preview.html`. If the port is occupied, choose an unused port explicitly and use its actual URL. The preview uses `tests/calendar/supabaseMock.js` and `fixtures.mjs`. Its MemoryRouter provides a mocked calendar and a synthetic address destination. It is not a mock of the whole application. If a populated week stays in loading, inspect the mock adapter's range support. `readCalendarPages` ends on an empty page, so a mock that repeats the entire dataset for every range never reaches an empty page. Distinguish this fixture problem from a live calendar failure.

Keep authenticated browser sessions separate. A feature flag read with `import.meta.env` depends on the Vite mode/build used. Restart the dev server after approved local env changes. A tool with Playwright locators may have viewport controls outside its page API. Consult tool help and restore a temporary override when finished. For standalone Playwright with an existing test runtime, use an explicit viewport and web-first assertions, and mask sensitive content before sharing screenshots.

## Check the matching screen

| Screen | Evidence to collect |
| --- | --- |
| Admin calendar | Search combined with builder/store/status/work type, next date and return, day and week, unassigned and overlapping worker periods. Open and close a project or worker preview, and check overflow. Use the preview's fail/restore switch for request-error paths. |
| Admin day print | Selected work day, separate order date where applicable, work/worker names, unassigned work and active filters. Compare standard and compact in-app previews on a busy day. Browser print/PDF is needed to prove page count or that rows are not clipped. |
| Address forms | Open the editor from the normal route or embedded calendar path as appropriate. Check a legacy template and custom work name, save feedback, and return navigation. On a read-only run, check initial values and controls without submitting. |
| Photos | Same-sized previews, collapsed limit and expansion, next/previous and Escape, focus return, and image loading. Check upload/delete only on authorized synthetic data. Existing files, including nonimages, must still open. |
| Worker | Use the right work date and role. Check address, builder, work and instructions, teammates only on shared dates when enabled, and report fields. Verify outsider and photo access separately if the task concerns authorization. |
| Invoice | Inspect table, totals, and existing flow. Opening a print preview or generating a test PDF is different from saving an invoice. Use a synthetic invoice for change-producing tests. |

If the browser does not expose a loaded image's request or status, report the visible result and use the approved test environment for transport or permission checks.

## Worker and calendar acceptance

- At 390 px, 440 × 956 and desktop, scroll a long task with the keyboard open and closed. Check that the opaque header, sticky Save and bottom navigation leave the first and last fields reachable. Check camera controls, per-photo comments, visible save feedback and tap targets of at least 44 CSS px.
- Preserve the compact black/gold layout, distinct finish and save actions, one visible timer, direct task switching, full instructions and a short “З вами” line. Avoid nested panels and duplicate selection highlights. Compare before and after at the same scroll position. A visual cleanup must retain existing actions.
- In day and week views check narrow worker lists, long names, grouping by address and filters. On a synthetic address exercise cancel, failed delete and confirmed soft delete. Check refresh, counts and selection after each. Verify `is_deleted` and retained history without deleting live data.
- For portal checks outside the calendar mock, use synthetic auth and API fixtures. Set dummy environment values and block unmocked outbound requests before navigation. Check console keys and failed requests after switching jobs. Record which cases used mocks.
