---
phase: quick-261127-uz3
plan: 01
subsystem: app/layout
tags: [css, stacking-context, account-menu, regression-test]
status: complete
requirements: [VIEW-04, VIEW-01]
key-files:
  modified:
    - packages/app/src/components/layout/SaasHeader.tsx
    - packages/app/src/components/layout/SaasHeader.test.tsx
commits: 2
plan_head_before: 8db442d
plan_head_after: d1cc54fccfc8dc85931f0df14388c7419c0f91a5
actuals:
  tokens: 4000
  tasks: 2
  commits: 2
---

# Quick 261127-uz3: Account menu stacking fix Summary

The SaaS header is now `relative z-[110]`, a stacking context above Lite's sticky `.filter-bar` (z-index 100), so the account menu dropdown paints over the filter bar. The header stays non-sticky.

## Commits

- 2d2e5eb test(quick-261127-uz3): failing regression test (RED; failed on the missing `relative` class, 12 passed / 1 failed)
- d1cc54f fix(app): header className `saas-header relative z-[110] ...` plus updated top comment (GREEN; 13/13)

## Regression test

`SaasHeader.test.tsx` reads the plain `.filter-bar` z-index from `packages/tokens/lite.css` at run time. It asserts that the value is finite, that the header has `relative`, that its `z-[N]` is greater than the filter bar value, and that the open account menu is contained in the header.

## Verification

- typecheck: pass (exit 0)
- tests (full app): 15 files, 198 tests passed
- build: success; `z-index:110` found in `packages/app/dist/assets/index-B15J3aI9.css`
- Invariant: no diff vs origin/main in packages/tokens, packages/core, js, css, index.css, UserMenu.tsx

## Deviations from Plan

None - plan executed as written.

## Pending human check (end-of-phase)

In a browser: open the account menu over the filter bar (Sign out clickable), scroll (filter bar pins, header scrolls away), open the project dialogs, repeat in dark theme.

## Self-Check: PASSED
