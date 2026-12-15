---
name: release-to-main
description: Prepare a Flooring Boss change for a main-branch PR or release decision. Use for release scope review, pre-merge checks, Git diff cleanup, PR drafting, and a data-preserving rollout or rollback plan.
---

# Prepare a Flooring Boss release

Use generic Superpowers review and finishing workflows when installed. This skill adds the Flooring Boss release checks and does not authorize remote actions.

1. Identify the intended checkout, HEAD, current branch and working tree. Inspect `git status --short --branch`, `git diff`, `git diff --cached`, and the branch diff against the verified base. For example, `git diff --name-status origin/main...HEAD` uses the local tracking ref. Report its freshness or verify the remote read-only when relevant. Preserve existing local edits. If no release branch is authorized, prepare the proposal in place.
2. Separate the release file list from unrelated work. Check app code, tests, lockfiles, feature flags, migration dependencies, and docs. Exclude credentials, local environment files, generated files, and machine-local Supabase state from a PR. Check repository settings or workflows for the actual release trigger before recommending merge. A merge can trigger deployment.
3. Run the relevant checks. For a release candidate, record the exact commit or working-tree scope, local tests, lint, production build, and relevant UI or role coverage. The project regression skill can supply the selection matrix. Do not claim full suite or hosted verification from a targeted local check.
4. Prepare a PR draft with scope, behavior changes, verification results, known gaps, required environment settings, and rollout order. GitHub MCP is useful for read-only branch/PR/check status. Use local Git and a textual PR draft if GitHub access is absent. Opening a remote PR, pushing, merging, deploying, and applying SQL are separate operations with their own authorization.
5. For scheduling or reporting releases, verify the target's current schema and flags before rollout. Include the prior known build and a data-preserving fallback. Never propose deleting reports, photos, assignment history, invoice records, or a bucket as a frontend rollback.

## When a change is missing on the main site

Compare the edited checkout and served local port against the hosted deployment revision and alias. Check build-time Vite flags, the targeted Supabase project, required migrations and the deployed Edge Function version separately. A new frontend build cannot install an RPC or publish scanner code. Report each verified layer and mark unknowns explicitly. For a rollback identify the exact prior change and recheck existing features without reverting unrelated work.

**Example** — `$release-to-main Підготуй draft PR для щоденних звітів. Відокрем календарні правки. Без push, merge і deploy.`

**Done when** the user has a reviewed file list, exact evidence, a draft PR, and a clear decision to proceed or hold. If requested, name the remaining approval, migration, or environment requirement.
