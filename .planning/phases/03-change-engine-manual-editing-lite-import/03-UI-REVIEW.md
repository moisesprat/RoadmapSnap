# Phase 3 — UI Review

**Audited:** 2026-12-05
**Baseline:** 03-UI-SPEC.md (approved 2026-11-28)
**Screenshots:** not captured. A dev server answered on localhost:3001 and :5173, but both Playwright captures (desktop, mobile) failed, so this is a code-only audit. The app sits behind Auth0, so first paint would be the login page in any case.
**Interaction captures:** off (workflow.ui_interaction_capture is false). Every interaction finding below comes from reading code.

Excluded as already tracked: PageStates `text-danger` dark contrast (deferred-items.md), Import disabled with zero workspaces (WR-04), the three real-browser checks in 03-UAT.md.

---

## Pillar Scores

| Pillar | Score | Key Finding |
|--------|-------|-------------|
| 1. Copywriting | 3/4 | Copy table is followed closely, but the entity-noun contract is met in one component out of seven |
| 2. Visuals | 3/4 | Three dialogs retype the close-button class string instead of using the shared `iconButton` |
| 3. Color | 3/4 | No hex values and a correct `danger-text` split, but the UserMenu item highlight uses accent outside the reserved list |
| 4. Typography | 3/4 | The 12/14/18 and 400/600 scale holds in new chrome, and no banned class appears in `components/edit` |
| 5. Spacing | 3/4 | `px-3` (12px, banned) remains in UserMenu, which is part of the header the spec migrates |
| 6. Experience Design | 3/4 | State coverage is strong (pending labels, 409/404/403 banners, reduced motion, Escape and Ctrl+Z). Nothing was observed in a browser, so it cannot score 4 |

**Overall: 18/24**

---

## Top 3 Priority Fixes

1. **Chrome copy ignores the workspace entity label (WARNING)** — Spec "Copywriting Contract": an imported Lite config can rename the entity, and Lite already shows the custom label, so the chrome must agree. `entityNouns` is read only in `DeliverablePanel.tsx:192`. These stay hardcoded: `AllDeliverablesDialog.tsx:99,103,128,130`, `DependencyPicker.tsx:213,236,285,286`, `GroupsDialog.tsx:49-55`, `ImportDialog.tsx:269-271`, `DeliverablePanel.tsx:462,722` and the header buttons in `SaasHeader.tsx` (`All deliverables`, `Add deliverable`). A workspace imported with `entity_labels` of "Initiative" shows "Initiative" in the Lite area and "deliverable" everywhere around it. Fix: thread `entityNouns(workspace)` into these components and into the count helpers.
2. **Retyped icon-button and menu class strings (WARNING)** — The spec says one module owns every class string so that Phase 2's drift is not repeated, and `chromeClasses.ts` ships `iconButton` for this. The close icon button is still hand-typed in `DeliverablePanel.tsx:465`, `GroupsDialog.tsx:354` and `AllDeliverablesDialog.tsx:105`, and the same long string is in `SaasHeader.tsx:57` (select) and `UndoToast.tsx:15` (`FOCUS_RING` redeclared). Fix: use `iconButton` for the three close buttons, and export `focusRing` and a `selectInput` from `chromeClasses.ts`.
3. **UserMenu breaks the chrome contract (WARNING)** — `UserMenu.tsx:69,82` use `px-3`, which the spec forbids. Line 82 uses `focus:bg-accent focus:text-on-accent focus:outline-none`, so accent fills a menu item, which is not on the reserved list. It also uses `focus:` rather than `focus-visible:` and has no ring, so a mouse click leaves an accent-filled row. Fix: use `px-2` or `px-4`, hover on `bg-bg-secondary`, and the shared 2px accent `focus-visible` outline. Also replace `max-w-[120px]` and `min-w-[220px]` with scale values.

Further items (minor):
4. `textDangerButton` is used for the dependency-row `Remove` (`DependencyPicker.tsx:167`). The Color section reserves danger text for delete flows. `Remove` drops a draft row that Discard undoes, so `textButton` fits the contract better.
5. `UndoToast.tsx:15` and the three inline close-button strings duplicate the focus ring. Move `focusRing` to `chromeClasses.ts`.
6. `LoginPage.tsx` still carries `text-4xl font-bold`, `bg-blue-600`, `px-8 py-3` and `font-medium`. This is out of scope for Phase 3 (Planner Note 7) but still open.

---

## Detailed Findings

### Pillar 1: Copywriting (3/4)
- **Pass:** No generic `Cancel`, `Submit`, `OK` or bare `Close` labels in `components/edit` or `components/layout`. Dismiss and confirm labels name their action (`Keep deliverable`, `Discard changes`, `Choose another file`). The Dismiss button name, the toast copy, the `Accepts .js up to 512 KB.` hint and the out-of-order string (`DeliverablePanel.tsx:698`) match the spec text.
- **Fail:** Entity-noun contract not honored (Top fix 1). About 14 hardcoded "deliverable(s)" literals in `components/edit/*.tsx` against a single `entityNouns` call.
- Aria-label `Close all deliverables dialog` (`AllDeliverablesDialog.tsx:103`) has no row in the spec's copy tables. The spec does not define this dialog's close name, so it is a gap in the spec rather than a deviation.

### Pillar 2: Visuals (3/4)
- **Pass:** Close icons are inline SVG with `aria-hidden` and an `aria-label` (no `✕` glyph). The toast icon is paired with text, so meaning does not depend on color. The drag tooltip is `aria-hidden`, `pointer-events-none` and `nowrap` with `maxWidth: 240` and ellipsis, as specified. The toast host is a Popover with a `z-[200]` fixed fallback and is re-shown on dialog open, so it stays above dialogs. The marker label carries `Drag to move, or open the deliverable to edit.` (`LiteTimelineGrid.tsx:171`).
- **Fail:** The retyped close buttons (Top fix 2). The hierarchy of one primary button per surface is respected.
- Not verified visually: panel slide, tooltip flip near the viewport edge, header wrap at 768/1024px.

### Pillar 3: Color (3/4)
- No hex or `rgb()` in `components/edit`, `components/layout`, `hooks` or `index.css`. All colors resolve through tokens.
- `danger-text` is used for every error text and icon in the panel, groups dialog, import dialog and toast, and `bg-danger` for the filled confirm, as the spec requires. The dependency-row error border uses `border-danger` (`DependencyPicker.tsx:152`), which is a border and so permitted.
- Accent use in the edit chrome: primary button fill, focus rings, the highlighted combobox option (`DependencyPicker.tsx:274`) and the dragged-marker outline. All four are on the reserved list. The import dropzone correctly uses `border-text-dark` on drag.
- **Fail:** The accent fill in UserMenu (Top fix 3), plus `Remove` in danger text (minor 4).

### Pillar 4: Typography (3/4)
- Sizes used in chrome: `text-12`, `text-14`, `text-18`. Weights: `font-400`, `font-600`. No banned `text-xs|sm|base|lg|xl` or `font-medium|bold|normal|semibold` in `components/edit` or `components/layout`. The one hit in new chrome is the Login page, which is out of scope.
- The `ViewOnlyBadge` is 12/600 on a 24px chip, as specified.
- Cannot score 4 without confirming rendered line-height and truncation on long names in a browser.

### Pillar 5: Spacing (3/4)
- The scale holds in the edit components (`gap-1/2/4/6`, `p-4/6`, `px-6 py-4`, `h-8` controls, `max-w-[480px]` panel, `max-w-[420px]` toast). `max-w-[240px]` on the workspace select is in the header, matching the spec's own exceptions list in spirit.
- **Fail:** `px-3` in `UserMenu.tsx:69,82` (12px, forbidden). The arbitrary values `max-w-[120px]` and `min-w-[220px]` (`UserMenu.tsx:59,67`) are not in the spec.
- Drag tooltip padding `px-2 py-1` (4/8) matches.

### Pillar 6: Experience Design (3/4)
- **Pass (from code):** Pending labels and disabled footers per the spec. Escape cancels the drag (`useMilestoneDrag.ts:174`) and `pointercancel` is handled. A 3px press threshold separates click from drag (`DRAG_THRESHOLD_PX`). The undo toast pauses on hover and focus, Ctrl/Cmd+Z skips text fields, and error toasts have no timer. The import report scrolls at `max-h-60`, the combobox at `max-h-48`, and `aria-busy` is set on the reading step. Panel and toast animation are gated behind `prefers-reduced-motion: no-preference`, and the skeleton uses `motion-safe`. Edit affordance CSS is scoped to `.lite-area[data-editable="true"]` and limited to cursor, underline and outline.
- **Gap:** The three real-browser checks (UAT) and any visual parity check were not exercised here. The UserMenu focus handling (Top fix 3) gives inconsistent keyboard and mouse feedback.
- Not covered by any evidence I could gather: tooltip flip, overlapping-marker grab, and the 768/1024px header wrap (all listed as backstops in the spec).

---

## Files Audited
- `packages/app/src/components/edit/*.tsx` (7070 lines across edit, layout and hooks)
- `packages/app/src/components/layout/{SaasHeader,UserMenu,PageStates}.tsx`, `chromeClasses.ts`
- `packages/app/src/components/lite/LiteTimelineGrid.tsx` (marker label only)
- `packages/app/src/hooks/{useMilestoneDrag,useUndoToast}.ts`
- `packages/app/src/index.css`, `packages/tokens/{tokens.css,components.css}`
- `packages/app/src/pages/LoginPage.tsx` (out-of-scope check only)
