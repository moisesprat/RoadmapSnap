---
phase: 03
review: 03-REVIEW.md
titles: json
findings:
  - id: WR-01
    severity: warning
    disposition: open
    title: "hoistGroupRestores puts a group's restore ahead of group.move undo ops, so undo can return groups in the wrong order"
  - id: IN-01
    severity: info
    disposition: open
    title: "The V15 guard also blocks a fresh install when the migrating role cannot bypass RLS"
  - id: IN-02
    severity: info
    disposition: open
    title: "A late undo failure replaces whatever toast is showing, including a newer undo toast"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "Undo of a delete cannot restore display order, and gives the deliverable a new id and version 1"
  - id: WR-03
    severity: warning
    disposition: fixed
    title: "V15 drops `projects.group_name` and `settings.group_order` irreversibly, with no check that V14 backfilled"
  - id: WR-04
    severity: warning
    disposition: skipped
    title: "\"Import Lite config\" is disabled until a workspace exists, which dead-ends an editor with zero workspaces"
  - id: WR-05
    severity: warning
    disposition: fixed
    title: "A failed undo is lost silently when the toast is replaced or dismissed while the undo is in flight"
  - id: IN-03
    severity: info
    disposition: open
    title: "Local (optimistic) and server ordering of ties differ"
  - id: IN-04
    severity: info
    disposition: open
    title: "The Groups dialog's duplicate check folds case, but the rule (D-16) and the database do not"
  - id: IN-05
    severity: info
    disposition: open
    title: "`Workspace.slug` is typed as required on a payload that never carries it"
  - id: IN-06
    severity: info
    disposition: open
    title: "Each project edit writes two UPDATEs (and two audit rows) per change set"
open: 7
total: 11
recorded: 2026-12-20T17:16:43.197Z
---

# Phase 03: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| WR-01 | warning | open | - |
| IN-01 | info | open | - |
| IN-02 | info | open | - |
| WR-02 | warning | fixed | 03-REVIEW-FIX.md (not in the current review) |
| WR-03 | warning | fixed | 03-REVIEW-FIX.md (not in the current review) |
| WR-04 | warning | skipped | 03-REVIEW-FIX.md (not in the current review) |
| WR-05 | warning | fixed | 03-REVIEW-FIX.md (not in the current review) |
| IN-03 | info | open | - (not in the current review) |
| IN-04 | info | open | - (not in the current review) |
| IN-05 | info | open | - (not in the current review) |
| IN-06 | info | open | - (not in the current review) |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.
