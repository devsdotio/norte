# 2026-12-04 · Rendyll + Claude Code · Pilot hardening: decisions + docs

Branch: `docs/pilot-hardening` (off `feat/F3.3-map-ui`, PR 18; docs only).

## Why
Rendyll tested the app and asked for docs aligned with the goals, a pass/fail checklist for the rider
and customer flows, and Angkas Padala/Pabili-style guards (prepaid rider credit, a harder distance fee)
without losing Norte's own selling point or blocking later modules.

## Decided with Rendyll
- **Dispatch:** customer chooses **Pick my rider** (as built) or **Fastest rider** (closest eligible
  riders, first accept wins) — ADR-027. Push alerts become a pilot must-have — ADR-032.
- **Prepaid rider commission credit:** GCash screenshot top-up, admin approves; held at accept,
  deducted at delivery, released on cancel; ₱200 to go online; never negative — ADR-028.
- **Pabili service fee** by item-budget band per zone, 100% to rider, default ₱0 — ADR-029.
- **Commission** stays 12% of the delivery fee only.
- **Distance:** straight line × road factor now; **Google Routes** once billing exists — ADR-030.
  (openrouteservice was first picked, then dropped: its free tier is non-commercial, as ADR-025 noted.)
- **Approach:** docs first, then one PR per blocker; new tables keyed by `job_kind` + `job_id`.
- Claude's calls (in the plan): fare guards, revoke `create_errand`, "Pin was wrong", drop-off photo,
  Fastest-rider defaults (5 riders / 5 km / 45 s), foreground GPS, Expo push, admin "Send back".

## What changed
- New: `docs/PILOT_CHECKLIST.md` (R1–R9, C1–C8, O1–O3 with current state), `docs/plans/pilot-hardening.md`.
- `DECISIONS.md`: ADR-027…032; ADR-008/010 pointers; ADR-025/026 marked built.
- `PHASE1_LOCKED`, `PAYMENTS`, `PRODUCT` (selling point), `MODULES` (shared job services),
  `FEATURES` + `PHASE1_STATUS` (new F1.10, F2.8, F2.9, F3.4 rescope, F5.6, F6.3/F6.4, F7.6; F1.3 → [x];
  F3.1 → 🔧), `BLUEPRINT_ALIGNMENT` (P3, B3, T2, T5, T6, D1–D3), `DATABASE` (planned tables),
  `SCALABILITY`, `OPEN_QUESTIONS` (#10 top-up account, #11 Google billing), `ROADMAP`, `ARCHITECTURE`,
  `COMPLIANCE`, `00-INDEX`, `AGENTS.md`, WORKBOARD.
- Stale facts fixed: all 26 migrations on hosted, `kyc-upload` v2 deployed, test counts
  (shared 173, mobile 44, SQL 331), palette = ADR-024, CI runs DB tests + e2e, guards partly built.

## Checks
- `doc-drift-auditor` run; its findings applied. `pnpm check:tests` OK (239). `pnpm typecheck` 3/3.

## Loose ends
- Test tier-2 rider is still stuck pending without a unit photo — first build item (F1.10). The
  earlier "just unblock" was interrupted; nothing was changed on hosted.
- Dev B's WORKBOARD block is stale (`xyp-frontend` merged in PR 19) — left for Dev B to edit.
- `payments.ts` still exports deprecated ₱50/₱60 constants (unused) — remove with tests later.
- Open: Norte GCash account for top-ups; when to open Google billing; palette confirmation (ADR-024).
