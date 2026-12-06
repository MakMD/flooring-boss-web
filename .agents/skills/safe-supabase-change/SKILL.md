---
name: safe-supabase-change
description: Plan, review, and verify Flooring Boss Supabase changes involving Postgres migrations, RPCs, RLS, Auth, Storage, or Edge Functions. Use for database contracts, policy failures, schema drift, and backend rollout or rollback.
---

# Safe Supabase change

Read [the Flooring Boss database contracts](references/database-contracts.md) for the affected feature. Use the generic Supabase and Postgres best-practices skills where available for platform details. Check official documentation through Supabase MCP or a browser, or use Context7 for library usage. These tools are optional. Use the repository and an authorized local CLI or PostgreSQL environment when project access is absent.

1. Establish the target and operation first. Treat `localhost` in the browser as a frontend location. Determine the configured backend without printing credentials. Use an approved project ref or local instance before issuing database calls. Read-only diagnostics should inspect metadata and scoped test data. Avoid remote calls if the requested scope is local.
2. Compare the actual transition path with current callers and the target's migration history when authorized. Check columns, types, relations, grants, RLS, existing RPC signatures, and data created by older clients. A SQL file in Git establishes intent. It does not establish whether the target already ran it.
3. Prepare the smallest compatible change. Preserve `profiles.id` and `people.user_id` integrity and use role-appropriate client tests. Audit object grants and row policies independently. For a privileged RPC, verify caller authorization, a fixed search path, and explicit execution grants. Keep private object paths inside their authorization scope.
4. Prefer synthetic data in an isolated local or staging environment. Separate successful role paths and denied paths. For diagnosis, report the failing API and observed error or outcome. For performance, show the exact query and compare plans on representative data before proposing indexes. CLI behavior can vary by version. Check command help before using it.
5. Stop before applying production migrations, deploying functions, or any destructive operation unless the user separately approves that exact action and target. Keep reports, invoices, photos, buckets, and assignment history through a rollback. Choose a data-preserving freeze or frontend rollback when it fits.

**Example** — `$safe-supabase-change Перевір, чи працівник може зберегти лише власний звіт на дату свого призначення. Production не чіпай.`

**Done when** the result identifies the target, evidence for each role, compatibility and rollback, and what remains unverified. Separate SQL/RLS simulation from real Auth, PostgREST, and Storage checks.
