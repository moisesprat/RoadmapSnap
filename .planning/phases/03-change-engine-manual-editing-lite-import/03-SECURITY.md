---
phase: "03"
slug: "change-engine-manual-editing-lite-import"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-05"
---

# Phase 03 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Browser → change-set endpoint | Editors post op lists to `POST /workspaces/:id/changesets`; the server re-validates every op and enforces role, tenant and version | Roadmap edits (names, dates, links, tags, dependencies, groups) |
| Browser → Lite import endpoints | Uploaded `config.js` source text sent as JSON to preview/confirm | Untrusted JavaScript source (parsed as data, never executed) |
| API → PostgreSQL (RLS) | All reads/writes on `request.dbClient` inside the tenant transaction | Tenant-scoped rows; org isolation via RLS session vars |
| Build context → API image | `.dockerignore` allowlist controls what ships in the image | Source, schema; secrets must stay out |
| npm registry → lockfile | New dependency (acorn) pinned and lockfile-tracked | Third-party code |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-03-01 | Tampering | core `validateOps` | high | mitigate | Strict field table, no coercion, unknown fields rejected (`ops.js:191-252`) | closed |
| T-03-02 | DoS | core op limits | medium | mitigate | `LIMITS`, OPS_MAX, name/tag/link/year bounds (`ops.js:30-39`, `applyOps.js`) | closed |
| T-03-03 | Elevation of privilege | groups table RLS | high | mitigate | ENABLE+FORCE RLS, `org_isolation` policy (`V14:81-84`); `rls-catalog.test.js` | closed |
| T-03-04 | Tampering | audit function search_path | high | mitigate | `SET search_path` re-applied (`V14:166`) | closed |
| T-03-05 | Repudiation | audit trail | medium | mitigate | Audit triggers on groups/dependencies, `change_set_id` stamping (`V14`) | closed |
| T-03-06 | DoS | `positionToDate` | low | mitigate | Non-finite → null, clamped range (`timeline.js:202-212`) | closed |
| T-03-07 | Tampering | cycle check | medium | mitigate | Server-authoritative `rejectCycles` (`changeEngine.js:324,339-345`) | closed |
| T-03-08 | Tampering | `__proto__` group names | medium | mitigate | Map-based model, prototype-safe `withEntry` | closed |
| T-03-09 | Elevation of privilege | viewer writes | high | mitigate | `requireRole('editor')` on changesets route | closed |
| T-03-10 | Info disclosure | sibling-workspace ids | high | mitigate | Every snapshot/write scoped by `workspace_id`; unknown id → 404 | closed |
| T-03-11 | Tampering | lost update | high | mitigate | `SELECT … FOR UPDATE`, version CONFLICT, rollback on ≥400 | closed |
| T-03-12 | DoS | oversized change sets | medium | mitigate | `maxItems: 500` + core OPS_MAX | closed |
| T-03-13 | Info disclosure | error bodies | low | mitigate | 23505 → DUPLICATE_NAME, no SQL in messages | closed |
| T-03-14 | Elevation of privilege | leftover project write routes | high | mitigate | Routes removed; route-coverage guard + 404 tests | closed |
| T-03-15 | Tampering | stored XSS via links | medium | mitigate | `safeHttpUrl` http/https only (`applyOps.js:334-346`) | closed |
| T-03-16 | Tampering | prototype pollution via config keys | high | mitigate | FORBIDDEN_KEY, null-prototype objects (`liteImport.js`, `evaluate.js`) | closed |
| T-03-17 | Tampering/DoS | reserved state keys | medium | mitigate | RESERVED_KEY blocking error | closed |
| T-03-18 | DoS | unbounded TIMELINE range | medium | mitigate | Years 1970..2200, 600-month cap | closed |
| T-03-19 | Elevation of privilege | viewer edit affordances | medium | mitigate | `editing = can('editor')`; API refuses regardless | closed |
| T-03-20 | Tampering | stored XSS in panel | medium | mitigate | No `dangerouslySetInnerHTML` on user data | closed |
| T-03-21 | Elevation of privilege | RCE via uploaded config.js | critical | mitigate | acorn parse + literal whitelist evaluator, no eval/Function/vm; static guard + 32 hostile fixtures | closed |
| T-03-22 | DoS | huge/nested uploads | high | mitigate | 600 KiB body / 512 KiB source cap, depth 32, 200k nodes, 100 errors | closed |
| T-03-23 | Info disclosure | source in logs | medium | mitigate | No logging in services/routes; 60-char snippets to uploader only | closed |
| T-03-24 | Tampering | client-sent model on confirm | high | mitigate | Confirm re-parses source; schema accepts name/filename/source only | closed |
| T-03-25 | Tampering | stale draft overwrite | high | mitigate | Version pinned at panel open, `expected` sent, 409 handling | closed |
| T-03-26 | Elevation of privilege | undo as bypass | high | mitigate | Undo posts server inverse through the same endpoint and checks | closed |
| T-03-27 | DoS | dry-run cycle check | low | accept | See Accepted Risks Log | closed |
| T-03-28 | Tampering | non-filterable list drift | medium | mitigate | Group ops maintain `non_filterable_groups` | closed |
| T-03-29 | DoS | per-pointermove re-render | low | mitigate | `style.left` during drag, one callback on release | closed |
| T-03-30 | Elevation of privilege | executing file in browser | high | mitigate | `file.text()` only, sent as JSON | closed |
| T-03-31 | Tampering | CSV formula injection | medium | accept | See Accepted Risks Log | closed |
| T-03-32 | Tampering | stub drift from API shape | medium | mitigate | Parity spec imports real `parseConfigSource`/`buildLiteImport` | closed |
| T-03-33 | Info disclosure | API image build context | high | mitigate | `.dockerignore` deny-all + minimal allowlist; CI guard | closed |
| T-03-34 | Info disclosure | GET snapshot cross-workspace/org | high | mitigate | `loadSnapshot` scoped by `workspace_id` in tenant transaction | closed |
| T-03-35 | Elevation of privilege | header actions for viewers | medium | mitigate | Actions only for `can('editor')`; API 403 | closed |
| T-03-36 | Tampering | second client write path | low | mitigate | Project write client/hooks/modals removed; `postChangeSet` only | closed |
| T-03-SC | Tampering | supply chain | high | accept (most plans) / mitigate (03-03, 03-19) | acorn pinned 8.19.0 with integrity hash, root lockfile only, `--ignore-scripts` in docker tests | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-03-01 | T-03-27 | Browser dry-run cycle check is a BFS per added edge, linear in nodes; workspaces are a few hundred deliverables. Server check is authoritative. (plan 03-15) | plan-time threat model | 2026-12-05 |
| AR-03-02 | T-03-31 | CSV formula injection in exports accepted and deferred from Phase 2 (`02-shared-core-lite-identical-view/deferred-items.md:7`); exposure grows in Phase 3 because imported/edited names reach other users' CSV exports. Revisit with export hardening. | plan-time threat model | 2026-12-05 |
| AR-03-03 | T-03-SC | Plans 03-01, 03-02, 03-04..03-18 installed no packages (verified by git history: manifest/lockfile changed only in cf46dd3 and 926efe3). | plan-time threat model | 2026-12-05 |

---

## Auditor Observations (outside the register, non-blocking)

1. `PATCH /workspaces/:workspaceId` (editor, `workspaces.js:133-232`) is a pre-existing route outside the change-set engine. It writes `settings`, `workflow_definition`, `entity_labels` and `dashboard_text` wholesale without core limits, so an editor could set timeline bounds outside the T-03-18 limits or let `non_filterable_groups` drift (T-03-28). Impact is limited to the editor's own tenant; the Phase 3 UI never calls it. Suggested: route settings through change-set ops or validate in the handler.
2. Fastify's default error handler returns `err.message` on 5xx; for an unmapped Postgres error that can expose a constraint name (no SQL text). A custom `setErrorHandler` would tighten T-03-13.
3. T-03-31 exposure grows with Phase 3 (see AR-03-02); the Phase 3 `deferred-items.md` does not re-list it.

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-05 | 37 | 37 | 0 | gsd-security-auditor (sonnet), ASVS L1, block_on high |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-05

## Security Audit 2026-12-20

| Metric | Count |
|---|---|
| Threats found | 37 |
| Closed | 37 |
| Open | 0 |
