# Risk-based regression matrix

| Change | Existing tests in the desktop checkout | Additional assertions to select |
| --- | --- | --- |
| Calendar and assignments | `tests/calendar-assignments.test.mjs`, `calendar-view.test.mjs`, `calendar-pagination.test.mjs`, `calendar-preview.test.mjs`, `work-assignments.test.mjs` | Work date differs from order date. Inclusive worker periods with different dates, overlap, primary fallback, unassigned work, and projects without work. Stable filtering when switching dates. |
| Work edits and invoices | `tests/work-type-invoice.test.mjs`, `work-assignments.test.mjs` | Ordinary Save, create/edit/delete retry boundaries, and invoice identity/date/amount before and after a schedule-only edit. A missing invoice or partially failed request needs a separate check from successful work persistence. |
| Worker reports and media | `tests/worker-report-draft.test.mjs`, `tests/worker-daily-report.test.mjs`, `service-media.test.mjs`, `local-regressions.test.mjs` | Progress data vs legacy completion, revision conflicts, photo paths and signed downloads, owner/admin/outsider with the correct roles. Use synthetic data for requests that write. |
| Names, areas, OCR | `tests/scan-translation.test.mjs`, `scan-import-review.test.mjs`, `scan-file-pipeline.test.mjs`, `scan-benchmark.test.mjs` | Legacy template fallback, custom name, explicit zero vs absent area, category and translation preservation, and import amount independent of square footage. |
| Worker notifications | `tests/worker-notifications.test.mjs` | Links resolve only permitted assignments. General notices, read/unread, empty and error states. |

Use explicit file paths for targeted runs, for example `node --test tests/work-assignments.test.mjs tests/work-type-invoice.test.mjs`. Test files are at the root of `tests/` in this matrix. Check for additional files and integration scripts in the active checkout rather than assuming they are installed or safe to run. The OCR test imports the TypeScript handler directly using Node's TypeScript support.

A PDF feature test should verify content and totals on a supplied synthetic sample. A green Vite build is a compilation check. It does not validate the flags or backend of a hosted deployment.

## Pick the evidence that could disprove the fix

- Worker state changes → test switch during load, refresh after start, two assigned workers and an outsider. A SQL simulation covers database rules only. Record separately whether independent browser sessions and signed photo downloads were exercised.
- Import changes → compare source, review, saved project and worker text. Mutate a fixture by shifting a note index and by omitting semantic analysis. A correct grand total cannot detect wrong instructions.
- Schema changes → exercise missing and current contracts, failed save then retry, and a stale revision. Assert no duplicate work, lost draft or false success. Mocked RPCs cannot verify deployed grants.
- Report each relevant case as passed, failed or untested with the environment and observed result. Keep sensitive data out of evidence.
