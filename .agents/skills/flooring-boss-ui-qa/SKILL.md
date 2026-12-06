---
name: flooring-boss-ui-qa
description: Exercise Flooring Boss in a browser for visual, responsive, and interaction regressions. Use for Playwright QA of calendar views, navigation, address forms, photos, print previews, and admin or worker screens.
---

# Flooring Boss UI QA

Use [the browser scenarios](references/browser-scenarios.md) to select the smallest repeatable path. Prefer the existing synthetic calendar preview. A normal Vite launch uses configured Supabase credentials, even when the browser URL is local.

1. State the URL, checkout, backend mode, test role, flags, and viewports. Choose desktop and narrow mobile when the change affects layout. Seed explicit work dates, periods, and status for calendar scenarios.
2. Use Playwright MCP, the browser tool's Playwright locators, or an existing Playwright runtime. Prefer role/name locators and observable assertions. If automation is unavailable, use manual browser checks and the repository's Node tests. Do not add a Playwright dependency merely to execute a review.
3. Reproduce the normal path and the exact reported regression. Check loading, empty, error, navigation, and keyboard behavior where relevant. For print, state whether you tested the in-app preview, print CSS, or actual pagination. For photo tests, verify a loaded image and intended access without copying signed URLs.
4. Report what was visible and any differences between desktop/mobile, mocked/live data, and admin/worker. A rendered admin preview of a worker is not evidence of worker RLS. Use a separate approved session when testing actual access.

**Example** — `$flooring-boss-ui-qa Відкрий синтетичний календар і перевір пошук, день/тиждень та відновлення після помилки на 1440 і 390 px.`

**Done when** the requested path has observable assertions, the viewport and data source are recorded, and unrun role, print, or Storage checks are listed separately.
