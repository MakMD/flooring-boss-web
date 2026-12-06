---
name: flooring-boss-project-context
description: Map Flooring Boss architecture, user roles, and cross-module business rules. Use when onboarding, tracing an unfamiliar behavior, or assessing a change that spans jobs, workers, calendars, invoices, media, or scanner imports.
---

# Flooring Boss project context

Use [the architecture and business rules](references/project-map.md) to choose the entry point and trace the data flow. Verify the current checkout first. The maintained desktop checkout and other worktrees can contain different migrations, tests, and feature flags.

1. Trace the route or user action to the React component, its helper or service, and the Supabase query, Storage path, or Edge Function. Identify the applicable role, feature flags, and data read from legacy records.
2. State the business rule in terms of the actual fields and the screen being discussed. For example, an address has an order date, a work can have a work date, an assignment has a worker-specific interval, and an invoice has its own billing date.
3. Distinguish repository evidence, locally tested behavior, and deployed state. A local Vite URL, SQL file, or feature flag in source is insufficient evidence about the deployed application.

**Example** — `$flooring-boss-project-context Знайди, чому додатковий виконавець у календарі не створює другий інвойс.`

**Done when** the explanation names the route, data sources, role and flag conditions, intended cross-module behavior, and any deployment facts that still need verification.
