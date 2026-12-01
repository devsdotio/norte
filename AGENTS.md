# Norte — instructions for humans and coding agents

Read this file first. **`docs/`** is canonical.

## What we are building

Pasabuy + delivery for **Bogo (Phase 1)**. See `docs/PRODUCT.md`, `docs/PAYMENTS.md`, **`docs/PHASE1_LOCKED.md`** for locked numbers.

**Where we are:** **`docs/PHASE1_STATUS.md`** — done / next / gaps. When a feature becomes pilot-usable, update that file **and** `docs/FEATURES.md` in the same PR.

## Repo map

| Path | Purpose |
|------|---------|
| `docs/PHASE1_STATUS.md` | **Live status: done / next / gaps** |
| `docs/PHASE1_LOCKED.md` | **Locked pilot parameters** |
| `docs/PAYMENTS.md` | Settlement modes, float, commission, ledger |
| `docs/FEATURES.md` | Feature IDs + tracker (`[x]` = pilot-usable) |
| `docs/DATABASE.md` | **Postgres schema, indexes, RLS, money types** |
| `docs/SCALABILITY.md` | **Traffic tiers, Realtime, scale path** |
| `docs/TESTING.md` | Required tests policy |
| `docs/MODULES.md` | How to add verticals without spaghetti |
| `apps/mobile` | Expo RN — customer + rider flavors (ADR-002) |
| `apps/web-admin` | Next.js admin (port 3001, service role server-only) |
| `packages/shared` | Domain + `PHASE1_BOGO` + **Vitest tests** |
| `supabase/migrations` | Migrations — head `20251201120000_kyc_upload_hardening.sql` |
| `supabase/functions` | Edge Functions — `kyc-upload` validates/re-encodes KYC images |

## Non-negotiables

1. Import domain rules from **`@norte/shared`** — never duplicate settlement/float logic in apps.
2. **Tests with domain changes** — update `*.test.ts` in the same PR (ADR-012).
3. **Configurable pilot** — use `PHASE1_BOGO` / zone DTO, not magic numbers in UI.
4. Float vs commission wallet stay separate (ADR-009).
5. Extend product via `docs/MODULES.md` checklist (enum → schema → test → migration → UI module).
6. Phase 1: Pabili + Padeliver only; Bogo zone only.
7. **DB / migrations** follow `docs/DATABASE.md`; capacity-sensitive features follow `docs/SCALABILITY.md`.

## Commands

```bash
pnpm install
pnpm typecheck
pnpm test

pnpm --filter @norte/web-admin dev        # admin → http://localhost:3001
pnpm --filter @norte/mobile dev:customer  # customer flavor
pnpm --filter @norte/mobile dev:rider     # rider flavor
npx supabase db reset                     # local DB (Docker)
```

Env files, migrations, storage buckets and the first admin user: **`README.md` → Run the projects**.

## When unsure

Check `PHASE1_LOCKED.md` before inventing fares, caps, or flows.

If code and docs disagree, treat the docs as authoritative and fix the drift in the same PR —
`docs/PHASE1_STATUS.md` and `docs/FEATURES.md` are the two files most likely to go stale.
