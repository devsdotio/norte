# Feature audit, 2026-12-28 — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a verified per-feature status report for Phase 1, money/trust findings, and a docs drift list.

**Architecture:** read-only subagents sweep feature areas in parallel and return structured rows;
the main session verifies every "broken / drift" claim against the cited lines, then writes one
report file. Docs fixes come after the developer reviews the report.

**Tech Stack:** repo only — `supabase/migrations`, `supabase/functions`, `apps/mobile`,
`apps/web-admin`, `packages/shared`, `supabase/tests`; graphify if installed, else grep.

**Spec:** `docs/superpowers/specs/2026-12-28-feature-audit-design.md`

## Global Constraints

- No product code, migration or test edits. Only `docs/` changes, on `docs/audit-2026-12-28`, PR `--base staging`.
- Never read `.env*`, `apps/*/.env*`, `supabase/.temp/**`.
- Don't decide or implement an OPEN row of `docs/BLUEPRINT_ALIGNMENT.md`.
- WORKBOARD: only edit Dev A (Rendyll)'s block.
- Status symbols as `PHASE1_STATUS.md` defines them (✅ 🔧 🟡 ⬜ 🚫); "done" = pilot-usable (FEATURES.md).

## Review Focus

- A doc says "on hosted": can't be checked here — report as "repo only, hosted unverified", never as confirmed.
- A feature built on a branch that never merged to `staging` — check `git branch -r --contains` / merge commits, not doc wording.
- A feature whose RPC exists but whose UI never calls it — grep the RPC name in `apps/`.
- A money RPC that writes a table also writable by client RLS policies — that's an ADR-016 breach even if the RPC is correct.
- A test file named in docs that doesn't exist or doesn't cover the claimed behaviour.

---

### Task 1: Docs-vs-code sweep (4 parallel Explore agents)

Areas: (a) F1.1–F1.16; (b) F2.1–F2.9, F3.1–F3.5; (c) F5.1–F5.7, F7.1–F7.9; (d) F6.1–F6.5, F9.1–F9.5.

- [ ] Each agent returns, per ID: claimed status (FEATURES / PHASE1_STATUS), true status, evidence (file:line for migration/RPC, screen, admin page, test), drift between the two docs or vs code, next step.
- [ ] Done when every Phase 1 ID in `FEATURES.md` has a row.

### Task 2: Money/trust review (2 parallel agents)

(a) float, commission, settlement: F2.4, F2.6, F6.1, F6.3, F6.4, F6.5, F7.6 — against `PAYMENTS.md`, `PHASE1_LOCKED.md`, `packages/shared/src/domain/payments.ts`.
(b) vouchers and trust: F9.1, F1.8, F1.11.

- [ ] Each returns findings with file:line, severity (bug / risk / gap / nit), failure scenario, and whether a test covers it.
- [ ] Check ADR-016 (no client writes to money/trust tables), ADR-009/028 (float vs commission separate), centavos, locked numbers vs `pilot-bogo.ts`.

### Task 3: Verify and write the report

- [ ] Read the cited lines for every "drift", "broken" or "bug" claim; drop or downgrade what doesn't hold.
- [ ] Also check WORKBOARD Dev A block, `AGENTS.md` repo map (head migration, file count), the unmerged `docs/F2.7-store-ranking-on-hosted` commit.
- [ ] Write `docs/team/AUDIT-2026-12-28.md`: feature table → money/trust findings by severity → docs drift list → code follow-ups.
- [ ] Commit by path.

### Task 4: Docs drift fixes (after developer review)

- [ ] Apply the approved drift fixes to `FEATURES.md` + `PHASE1_STATUS.md` together, WORKBOARD Dev A block, `AGENTS.md`.
- [ ] Commit, push, PR `--base staging`.
