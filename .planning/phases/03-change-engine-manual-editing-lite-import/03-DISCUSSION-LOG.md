# Phase 3: Change Engine, Manual Editing & Lite Import - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-11-27
**Phase:** 03-change-engine-manual-editing-lite-import
**Areas discussed:** Editing surface, Drag & dependency picker, Conflicts & undo, Lite import flow, Groups policy

---

## Editing surface

| Question | Options | Selected |
|----------|---------|----------|
| How an editor opens a deliverable | Click row or bar / Edit mode toggle / Header list only | Click row or bar |
| Creating deliverables and groups | Header + group buttons / Inline '+' per group / Both | Header + group buttons |
| Save model | Explicit Save / Autosave per field | Explicit Save |
| What viewers see | Pure Lite view / Read-only panel / Disabled buttons | Pure Lite view |

---

## Drag & dependency picker

| Question | Options | Selected |
|----------|---------|----------|
| Drag scope | One milestone, day snap / Milestone + whole bar / Week snap | One milestone, day snap |
| Out-of-order dates | Allow, show warning / Reject / Clamp drag only | Allow, show warning |
| Picker shape | Task + optional milestones / Task only / Always pick milestones | Task + optional milestones |
| Cycle reporting | Inline with path / Filter out options / Error on save only | Inline with path |

---

## Conflicts & undo

| Question | Options | Selected |
|----------|---------|----------|
| Concurrency detection | Per-item version / Workspace revision / Hybrid | Per-item version |
| Conflict UX | Keep panel + Refresh / Toast + auto-refresh / Show both versions | Keep panel + Refresh |
| Undo model | Last change, ~10s toast / Undo stack (session) / Toast, delete only | Last change, ~10s toast |
| Undo of a delete | Full restore / Full restore, same IDs / Soft delete | Full restore (new IDs allowed) |

---

## Lite import flow

| Question | Options | Selected |
|----------|---------|----------|
| Import target | Always a new workspace / New or replace existing | Always a new workspace |
| Display config storage | Existing workspace columns / Same + keep TODAY / Same + settings editor | Existing workspace columns |
| Validation strictness | Errors block, warnings pass / Lenient, skip bad rows / Strict, warnings block | Errors block, warnings pass |
| Preview | Report + live Lite render / Report + summary only | Report + live Lite render |

---

## Groups policy

| Question | Options | Selected |
|----------|---------|----------|
| Deleting a non-empty group | Move to ungrouped / Choose: ungroup or delete all / Block if not empty | Move to ungrouped |
| Ungrouped deliverables | Yes, like Lite / Group required | Yes, like Lite (NULL, never '') |

---

## Claude's Discretion

Op names and shapes beyond the research baseline, version field choice, error codes, panel/groups-manager/toast UI, how undo inverse sets are built, `audit_events.change_set_id`, moving `validateConfig` into core, upload limits and `.json` support, triage of Phase 2 WR findings on new write paths.

## Deferred Ideas

- Workspace settings editor (labels, dashboard text, workflow)
- Import that replaces or re-syncs an existing workspace
- Multi-step undo stack
- Dragging a whole bar to shift all milestones
