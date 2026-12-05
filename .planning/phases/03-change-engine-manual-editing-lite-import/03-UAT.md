---
status: testing
phase: 03-change-engine-manual-editing-lite-import
source: [03-VERIFICATION.md]
started: 2026-12-05T00:00:00Z
updated: 2026-12-05T00:00:00Z
---

## Current Test

number: 1
name: Drag tooltip at viewport edges and with a 12-character milestone key
expected: |
  The drag tooltip flips to stay inside the viewport, the 12-character key does not clip or overflow the tooltip, and the marker still lands on the dropped date.
awaiting: user response

## Tests

### 1. Drag tooltip at viewport edges and with a 12-character milestone key
expected: Drag a marker near the left and right viewport edges, and on a deliverable with a 12-character milestone key. The tooltip flips to stay inside the viewport, the key does not clip or overflow, and the marker lands on the dropped date. (Closes WINDOWS.md entry 2.)
result: [pending]

### 2. Lite import end to end in a real browser
expected: In a running stack as an editor, open Import Lite config, upload a real config_*.js sample, read the report, confirm. The report lists counts and warnings, the preview looks like Lite for that file, confirm creates and selects a new workspace, the existing workspace is untouched, and "Imported {name} as a new workspace." shows.
result: [pending]

### 3. Delete, undo toast and keyboard undo
expected: As an editor, delete a deliverable with inbound and outbound dependencies, press Undo in the toast, then press Ctrl/Cmd+Z after a second edit. The deliverable returns with its milestones and dependencies (new id, at the end of its group per WR-02), the toast shows "Change undone.", the toast stays above the open panel and dialogs, its timer pauses on hover or focus, and the shortcut undoes only the latest change.
result: [pending]

## Summary

total: 3
passed: 0
issues: 0
pending: 3
skipped: 0
blocked: 0

## Gaps
