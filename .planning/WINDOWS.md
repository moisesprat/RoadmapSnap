---
schema_version: 1
open_count: 0
waived_count: 0
fixed_count: 2
total_count: 2
last_updated: 2026-12-20T17:19:17.814Z
---

# Broken Windows Ledger

> Cross-phase defect register. With `workflow.windows_enforce` enabled, `/gsd-ship` blocks while `open_count > 0`.
> Waive with `gsd-tools windows waive <id> "<reason>"` (reason required).
> Mark fixed with `gsd-tools windows fixed <id>`.

| id | phase | kind | file | line | description | status | reason | recorded_at | resolved_at |
|----|-------|------|------|------|-------------|--------|--------|-------------|-------------|
| 1 | 03 | unrun-verify | packages/app/src/hooks/useMilestoneDrag.ts |  | 03-17: marker drag not exercised in a real browser (jsdom has no layout or pointer capture): grab cursor, pointer capture, tooltip flip at viewport edges and 12-character key backstop need a browser run | fixed |  | 2026-12-05T06:42:50.845Z | 2026-12-05T07:05:53.881Z |
| 2 | 03 | unrun-verify | packages/app/src/components/edit/DragTooltip.tsx |  | 03-19: drag tooltip flip at viewport edges and a 12-character milestone key (UI-SPEC long-text backstop) are not covered by the parity browser specs; the grab cursor, pointer-driven drag and overlap are | fixed |  | 2026-12-05T07:05:53.995Z | 2026-12-20T17:19:17.814Z |

````json
[
  {
    "id": 1,
    "kind": "unrun-verify",
    "phase": "03",
    "file": "packages/app/src/hooks/useMilestoneDrag.ts",
    "line": null,
    "description": "03-17: marker drag not exercised in a real browser (jsdom has no layout or pointer capture): grab cursor, pointer capture, tooltip flip at viewport edges and 12-character key backstop need a browser run",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-05T06:42:50.845Z",
    "resolved_at": "2026-12-05T07:05:53.881Z",
    "milestone": null
  },
  {
    "id": 2,
    "kind": "unrun-verify",
    "phase": "03",
    "file": "packages/app/src/components/edit/DragTooltip.tsx",
    "line": null,
    "description": "03-19: drag tooltip flip at viewport edges and a 12-character milestone key (UI-SPEC long-text backstop) are not covered by the parity browser specs; the grab cursor, pointer-driven drag and overlap are",
    "status": "fixed",
    "reason": "",
    "recorded_at": "2026-12-05T07:05:53.995Z",
    "resolved_at": "2026-12-20T17:19:17.814Z",
    "milestone": null
  }
]
````
