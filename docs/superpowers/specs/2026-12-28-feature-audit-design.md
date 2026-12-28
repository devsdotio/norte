# Feature audit, 2026-12-28 — design

**Why:** before the pilot, both developers need one trustworthy picture of what is done, what is
weak and what is missing, instead of status docs that have drifted from the code.

**Goals**
- Every Phase 1 feature ID in `docs/FEATURES.md` (F1.x–F9.x, Phase 1 rows) gets a true status
  backed by evidence in the repo (migration, RPC, screen, admin page, tests).
- Every place where `FEATURES.md`, `PHASE1_STATUS.md` or `WORKBOARD.md` disagree with the code or
  with each other is listed.
- The money and trust features get a code review: F2.4, F2.6, F6.1, F6.3, F6.4, F6.5, F7.6, F9.1,
  F1.8, F1.11 — correctness against `PHASE1_LOCKED.md` / `PAYMENTS.md`, ADR-016 (writes via
  SECURITY DEFINER RPCs only), RLS, and test coverage.
- A next step per feature, docs fixes first.

**Non-goals:** no product code changes; no hosted-database checks (connector not authorised);
Phase 2 rows only confirmed as not started.

**Anti-goals:** a report that repeats doc claims without checking code; fixing code bugs inside
this pass; touching an OPEN row of `BLUEPRINT_ALIGNMENT.md`.

**Approaches considered**
- A. Docs vs code for all features — chosen as the base.
- B. A + full quality review of all features — too slow for the value outside money/trust.
- C. B + hosted check — needs Supabase connector authorisation.
- **Picked: A + B for money/trust only** (developer's choice, 2026-12-28).

**Output**
- `docs/team/AUDIT-2026-12-28.md`: one row per feature — claimed status, true status, evidence,
  drift, next step; then money/trust findings ranked by severity; then a docs drift list.
- A docs-only PR to `staging` fixing the drift (after the developer reviews the report).
- Code defects go to the report's follow-up list, not fixed here.

**Builder's calls:** split the sweep across read-only subagents by feature area; verify every
"broken" claim by reading the cited lines before it goes in the report.
