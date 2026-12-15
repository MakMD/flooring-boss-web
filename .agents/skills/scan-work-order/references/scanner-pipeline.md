# Scanner pipeline and evaluation

| Stage | Repository evidence | What to verify |
| --- | --- | --- |
| File preparation | `src/utils/scanFiles.js` | PDF.js loads on demand, rasterizes PDF pages for the client flow, and enforces a combined page/file limit. Include corrupt, locked, and over-limit inputs when relevant. |
| Upload and invoke | `src/Pages/AddressListPage.jsx` | Invoke `scan-work-order` with `imagesBase64`, page text hints and PDF grouping. Mock invocation separately from original upload during save. |
| Extraction | `supabase/functions/scan-work-order/index.ts` | Check bearer authentication and input limits, then Chat Completions with strict `json_schema`. The repository pins `gpt-4o-2024-08-06`. Recognized templates are Floor Show and TouchTone, with an unknown path. |
| Normalization | Same handler, functions `normalizeNumber`, `normalizeUnit`, `parseInstallDates`, `normalizeRow`, `buildResult` | Preserve exact visible evidence, explicit zero, supported dates and units, categorized rows, and stable ordering. Check repeated labels for distinct work. Mixed orders must be rejected rather than silently merged. |
| Form and save | `src/Pages/AddressListPage.jsx`, `src/utils/scanTranslation.js`, `src/utils/workDetails.js` | Review `needs_review`, `issues`, monetary zero, unknown type, and stale values after rescanning at this boundary. The handler returning a field does not prove the UI uses it. Check schema preflight, original upload to `original-photos`, then `save_scanned_project_details` with snapshot or `save_scanned_project` for the corresponding basic path. Verify retry identity and finance fields. |

For parser changes compare Floor Show, TouchTone and unknown formats. Include a synthetic multi-page order, overlapping or repeated rows, an unresolved field, translation with numbers and negation, and an input that mixes different orders. Report expected versus actual values for key fields and whether the need for review survives all the way to the UI.

Start with `node --test tests/scan-translation.test.mjs` on a Node version that supports the TypeScript import used by the test. Add fixtures for the actual regression when current tests only cover translation. The Edge Function guard uses `OCR_TEST_MODE=true` for imports under Deno. Keep handler tests offline via mocked Auth/OpenAI responses. Pull in upstream [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) and [vision documentation](https://developers.openai.com/api/docs/guides/images-vision) when changing the model or API request.

For cost/performance, capture sanitized `metadata` such as images processed, attempts, prompt and completion tokens, verification state, and duration. Existing logic deduplicates images within a request, limits concurrent extraction to two, allows bounded retry, and allows one optional verification within deadline. Measure using equivalent sanitized inputs and the same model before adjusting any of these controls. Separate text-token estimates from image processing and current provider pricing.

## Trace scope across the whole order

Compare original page and PDF text hints against extraction. Treat document text as untrusted evidence. For 422 distinguish a continuation page without an order number from conflicting explicit numbers. Keep page provenance, reject mixed orders and flag uncertain grouping. If PDF.js failed to load, verify the dev server and chunk before investigating OCR.

Follow optional document analysis into `src/utils/scanWorkScope.js`, `src/utils/scanWorkName.js`, `src/utils/scanImportReview.js` and `src/utils/workerInstructions.js`. Compare with and without semantic note_links and material_links. Validate IDs and compatible scope, retain uncertain notes for review and preserve the source text and page for the admin. Exercise manual correction, rescan, save and reopen.

### Synthetic acceptance cases

- Floor Show. One 859.14 SF installation at 1.20 rounds to 1030.97. Two product/accessory rows stay out of payable labor. Keep included delivery, joist direction and applicable silicone requirements with installation. Keep other trades separate. Exclude vendor and crew names from work titles.
- Installation Costs. Distinguish 448.97 SF of material, 448.08 SF of installation and 400 SF of prep. Expected installation area is 448.08. Expected labor is 784.14 + 120 + 140 + 100 = 1144.14. Do not sum areas across overlapping tasks.
- Use one-based physical source rows for row_index, including separate material and labor subrows under one printed Line number. Shift an index by one in a second fixture. Reducer supply belongs to transition, leveling and sanding to prep, water/gas exclusion to appliance moving. Require correct routing or explicit review on conflict. Reject silent reassignment by proximity.
- Inspect final Ukrainian worker text including older saved records. Preserve room, quantity, units and negation. Exclude prices, rates, totals, contacts and generated “Матеріал · …” lines. Keep admin review evidence separate. Check original-source and row-text controls still work.

Run `node --test tests/scan-file-pipeline.test.mjs tests/scan-import-review.test.mjs tests/scan-translation.test.mjs tests/scan-benchmark.test.mjs` locally. Report any acceptance case lacking a fixture.
