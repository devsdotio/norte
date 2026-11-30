# Norte — instructions for humans and coding agents

Read this file first. **`docs/`** is canonical.

## What we are building

Pasabuy + delivery for **Bogo (Phase 1)**. See `docs/PRODUCT.md`, `docs/PAYMENTS.md`, **`docs/PHASE1_LOCKED.md`** for locked numbers.

## Repo map

| Path | Purpose |
|------|---------|
| `docs/PHASE1_LOCKED.md` | **Locked pilot parameters** |
| `docs/DATABASE.md` | **Postgres schema, indexes, RLS, money types** |
| `docs/SCALABILITY.md` | **Traffic tiers, Realtime, scale path** |
| `docs/TESTING.md` | Required tests policy |
| `docs/MODULES.md` | How to add verticals without spaghetti |
| `packages/shared` | Domain + `PHASE1_BOGO` + **Vitest tests** |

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
```

## When unsure

Check `PHASE1_LOCKED.md` before inventing fares, caps, or flows.