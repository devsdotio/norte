# Sugo — instructions for humans and coding agents

Read this file first. It is the **tool-agnostic** source of truth for how we build Sugo. Cursor (`.cursor/rules/`), Claude (`CLAUDE.md`), and other assistants should stay aligned with it—do not invent product rules that contradict `docs/`.

## What we are building

**Sugo** is a capability-based mobility and logistics platform for provincial markets. **Phase 1 MVP:** Sugo Food & Mart and Sugo Padala. **Phase 2:** Sugo Sakay and Sugo Barkada (after LGU/TODA and LTFRB compliance).

**Launch geography:** Bogo City, Cebu first; expand across **4th District, North Cebu** via zone configuration—not hardcoded city logic in app code.

## Repo map

| Path | Purpose |
|------|---------|
| `docs/PRODUCT.md` | Vision, tiers, brand, revenue |
| `docs/FEATURES.md` | Feature IDs (F1.1, F2.1, …) and status |
| `docs/ARCHITECTURE.md` | Stack, monorepo, integrations |
| `docs/DECISIONS.md` | Locked ADR-style choices |
| `docs/ROADMAP.md` | Sprints and phase gates |
| `docs/COMPLIANCE.md` | Legal, privacy, transport compliance checklist |
| `apps/mobile` | Expo (React Native) — customer + driver **flavors** in one app |
| `apps/web-admin` | Next.js admin + merchant operations |
| `packages/shared` | Types, Zod schemas, constants, fare/maps interfaces |

## Non-negotiables

1. **Shared types live in `packages/shared`** — mobile and web must import the same enums (vehicle tier, service vertical, order states). Never duplicate domain types in apps.
2. **Feature IDs** — When implementing or reviewing work, reference `docs/FEATURES.md` IDs in PR titles/commits (e.g. `F3.4: proof of delivery upload`).
3. **Phase gates** — Do not ship Sakay/Barkada UI or dispatch paths until Phase 2 compliance items in `docs/COMPLIANCE.md` are satisfied.
4. **Maps** — Use the abstraction in `@sugo/shared` (`MapsProvider`); do not hardcode Google or Mapbox in feature code until an ADR updates `docs/DECISIONS.md`.
5. **Payments** — Xendit is the target gateway; wallet/ledger logic must be idempotent and server-authoritative (Supabase/Postgres), not client-only.
6. **Security** — Supabase RLS on all user data; no service role keys in mobile; secrets only in env, never committed.
7. **Provincial constraints** — Design for weak signal (offline queues), landmark-heavy addresses, and low-end Android devices.

## Workflow (two developers + AI)

- **Branch:** `feat/Fx.x-short-name` or `fix/Fx.x-…` tied to feature ID when possible.
- **Before large changes:** Skim `docs/ARCHITECTURE.md` and relevant ADRs in `docs/DECISIONS.md`.
- **Conflicts:** If AI suggests a stack or product change, update `docs/DECISIONS.md` first, then code.
- **Scope:** Prefer the smallest diff that satisfies the feature ID; do not expand Phase 2 scope in Phase 1 PRs.

## Commands

```bash
pnpm install
pnpm dev          # all apps via Turborepo (when wired)
pnpm typecheck
pnpm lint
```

## When unsure

Stop and ask the team. Do not guess fare rules, tier-to-service mapping, or compliance requirements—they are defined in `docs/PRODUCT.md` and `docs/COMPLIANCE.md`.