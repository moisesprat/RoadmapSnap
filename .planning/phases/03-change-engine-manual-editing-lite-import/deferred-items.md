# Phase 3 deferred items

Out-of-scope discoveries logged by executors; none of these block a plan.

## 03-12

- `packages/app/src/components/layout/PageStates.tsx` (Phase 2, lines 51 and 69) styles its error titles with `text-danger`, the fill color. On the dark theme that is about 3.3:1 as text, the same defect `--color-danger-text` now fixes for the deliverable panel. Switch both `titleClass` values to `text-danger-text`. Not touched in 03-12 because the plan scopes the token's use to the panel and the shared button class.
