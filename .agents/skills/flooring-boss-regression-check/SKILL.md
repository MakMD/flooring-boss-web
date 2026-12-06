---
name: flooring-boss-regression-check
description: Verify Flooring Boss changes against critical behavior and local quality gates. Use after implementation or during review for assignment dates, billing, reports, photos, scanner imports, tests, lint, and builds.
---

# Flooring Boss regression checks

Use [the risk-based regression matrix](references/regression-matrix.md). Select cases by changed behavior and downstream dependencies. Review normal callers, old data, failure behavior, and role boundaries. A green unit test proves only the behavior it covers.

1. Start with Git status and the affected diff. Inspect unstaged, staged, and intended untracked files separately. Record a baseline where failures may already exist.
2. Use the repo's `node --test` suites for the affected behavior. For broad checks use `node --test tests/*.test.mjs`, `npm run lint`, and `npm run build` if scope permits. Check current test names and package scripts first. No npm test script is assumed.
3. For cross-module changes compare observable outcomes across both callers. A scheduling edit should preserve legacy Save and billing, a daily report should preserve existing work status and invoice, and OCR area must not become a payment.
4. Escalate to browser or isolated Supabase testing only for behavior the local tests do not establish. Separate lint/build output, mock outcomes, local database behavior, and real API results. Report skipped and failed checks plainly.

**Example** — `$flooring-boss-regression-check Перевір зміну діапазону додаткового виконавця, старі призначення й інвойс; запусти цільові тести та lint.`

**Done when** there is evidence for the changed path, its most important fallback and failure case, and a clear record of remaining gaps.
