---
date: 2026-12-19
dev: Rendyll
agent: claude-code
branch: fix/padeliver-cancel-case
features: [F3.4, F7.4]
---

# Padeliver parcel cases

## Goal
Close the gap ADR-048 left: an ops cancel of a Padeliver after "Head to pickup" recorded nothing about a
parcel that may still be with the rider. Now it opens a "to settle" case ops can see and close.

## Done
- Migration `20251225090000_padeliver_parcel_cases.sql`:
  - `errand_cancel_cases.kind` (`goods` default | `parcel`); the old column checks on `cancelled_from` and
    `outcome` are replaced by one table check `errand_cancel_cases_kind_shape` (a parcel case comes from
    `picking_up`/`in_transit`, has no receipt and zero amounts, and takes only parcel outcomes);
  - `release_errand_float_on_cancel` (body from `20251218090000`) gains a Padeliver branch: a Padeliver with a
    rider cancelled in `picking_up`/`in_transit` opens a `parcel` case; declared cash untouched;
  - `admin_resolve_cancel_case` (body from `20251206120000`, same six arguments) accepts
    `parcel_returned_to_seller`, `parcel_delivered`, `parcel_not_picked_up` and refuses the other kind's outcomes.
- Shared: `CancelCaseKind`, `ParcelCaseOutcome`, `cancelCaseOutcomesFor`, `anyCancelCaseOutcomeLabel`
  (`packages/shared/src/domain/cancel-cases.ts`, test `parcel-cases.test.ts`).
- Admin: the To settle list (`cancel-cases-table.tsx`) shows a parcel case as "Padeliver parcel" with where it may
  be; the Settle control offers the parcel outcomes for it (`cancel-case-resolve-control.tsx`); `fetchOpenCancelCases`
  reads `kind`; page intro text covers both kinds.
- SQL test `supabase/tests/padeliver_cancel_cases.test.sql` (28 checks); `cancel_goods_cases.test.sql` section 5 now
  expects a parcel case (logged in `TEST_CHANGES.md`).
- Docs: ADR-049 in `DECISIONS.md`, `DATABASE.md` (table row, implementation status, head/count), `PAYMENTS.md`,
  `PHASE1_STATUS.md` (F3.1–F3.4 row, migration count), `AGENTS.md`.

## Decisions
- Developer, 2026-12-19: a parcel case is custody only (no amounts) and reuses `errand_cancel_cases` with a kind
  column (ADR-049). The F1.2 "customer's fault" answer is still required when settling.

## Not done / loose ends
- ADR-048 (on PR #75's branch, not on staging) still says "Known gap … until a parcel case exists". Once #75 is
  merged, change that bullet to "Closed by ADR-049 (`20251225090000`)".
- Admin view not checked in a browser (no parcel case exists on hosted until the migration is pushed).
- The rider app doesn't show the case (riders can read their own rows; no screen yet, same as goods cases).

## Verification
- `node scripts/test-db-hosted.mjs --with-migration …20251225090000… ` (rolled back): `padeliver_cancel_cases` 28/28,
  `cancel_goods_cases` 44/44; full suite (34 files) all ok.
- `pnpm typecheck` ok; `@norte/shared` tests 633 passed; `pnpm verify` exit 0 (shared 633, mobile 340, web-admin 28 tests; lint 0 errors; builds ok).
- `rls-reviewer`: no blocking issues; its fix (ADR-048 is only on #75) and nits applied as comments/ADR wording.

## For Dev B
- Migration `20251225090000_padeliver_parcel_cases.sql` is **not on hosted**. Push it after #75/#76
  (`20251223090000`, `20251224090000`) are on hosted, with the developer's go-ahead.
- `errand_cancel_cases` rows now have `kind`; code that lists cases should not assume a Pabili.
