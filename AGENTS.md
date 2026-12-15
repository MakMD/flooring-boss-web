# Flooring Boss

- Work in the requested checkout. Inspect Git status and preserve existing work. Scope changes and verification to the task.
- Production database changes, deploy, push, merge, and destructive operations require separate user approval. Local previews can use a live Supabase configuration. Verify the target before any write and prefer synthetic data for tests.
- Use the matching project skill in `.agents/skills/` for domain, database, scanner, UI QA, regression, or release work. Generic workflow skills can complement these project instructions.

## Choose the workflow

- Trace an unfamiliar data flow with `flooring-boss-project-context`. For the worker portal, crews, time tracking, reports and plan publication use `flooring-boss-worker-portal`.
- Use `scan-work-order` for extraction through saved instructions. For schema, permission, Storage or RPC issues add `safe-supabase-change`.
- Select tests with `flooring-boss-regression-check` and browser checks with `flooring-boss-ui-qa`. Use `release-to-main` to distinguish local, hosted frontend and backend versions.
- For a rollback, isolate the requested change against the last known good state. Preserve unrelated edits, data and earlier features. If attribution is unclear, clarify the scope before overwriting work.
