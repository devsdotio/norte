# Norte

**Pasabuy and delivery** for Bogo City (pilot) → **4th District, North Cebu**.

Customers pick a rider → rider confirms → buys and/or picks up → pays per [docs/PAYMENTS.md](./docs/PAYMENTS.md) (COD float, prefund, or delivery-only).

## Docs

| Document | Description |
|----------|-------------|
| [AGENTS.md](./AGENTS.md) | AI + dev instructions |
| [docs/team/WORKBOARD.md](./docs/team/WORKBOARD.md) | **Who is working on what right now** |
| [docs/BLUEPRINT_ALIGNMENT.md](./docs/BLUEPRINT_ALIGNMENT.md) | Concept PDF vs repo — decisions |
| [docs/AI_WORKFLOW.md](./docs/AI_WORKFLOW.md) | Claude Code, MCP, Obsidian setup |
| [docs/PRODUCT.md](./docs/PRODUCT.md) | Product & tiers |
| [docs/PAYMENTS.md](./docs/PAYMENTS.md) | **Cash on hand, settlement modes** |
| [docs/PILOT.md](./docs/PILOT.md) | Bogo MVP scope |
| [docs/FEATURES.md](./docs/FEATURES.md) | Feature tracker |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Stack |
| [docs/DATABASE.md](./docs/DATABASE.md) | **Schema, indexes, RLS, optimization** |
| [docs/SCALABILITY.md](./docs/SCALABILITY.md) | **Traffic growth & capacity** |
| [docs/PHASE1_LOCKED.md](./docs/PHASE1_LOCKED.md) | Locked Bogo pilot numbers |
| [docs/PHASE1_STATUS.md](./docs/PHASE1_STATUS.md) | **What's done / next / gaps** |
| [docs/TESTING.md](./docs/TESTING.md) | Testing policy |
| [docs/MODULES.md](./docs/MODULES.md) | Extensibility |
| [docs/DECISIONS.md](./docs/DECISIONS.md) | ADRs |

**Start with [docs/PHASE1_STATUS.md](./docs/PHASE1_STATUS.md)** — it is the live "done / next / gaps" list.

## Quick start

```bash
pnpm install
pnpm typecheck
pnpm test
```

> If `@norte/shared` fails to resolve after pulling the `sugo` → `norte` rename, the workspace
> links in `node_modules` are stale — rerun `pnpm install --frozen-lockfile`.

## Run the projects

### 0. Prerequisites

| Tool | Version | Needed for |
|------|---------|------------|
| Node | 20 (see `.nvmrc`) | everything |
| pnpm | 9.15.x (`packageManager`) | everything |
| Supabase CLI + Docker | current | migrations, local stack |
| Expo Go or an EAS dev build | current | mobile |
| Android Studio / Xcode | optional | emulators, native builds |

### 1. Database

Hosted project:

```bash
npx supabase link --project-ref <ref>
npx supabase db push        # applies supabase/migrations/* in filename order
```

Local stack:

```bash
npx supabase start
npx supabase db reset       # migrations + seed.sql
```

Deploy the KYC upload function — rider verification uploads fail without it:

```bash
npx supabase functions deploy kyc-upload
```

Then confirm the migration list, the `kyc-documents` and `errand-receipts` buckets, the
`expire-stale-rider-confirms` pg_cron job, and promote the first admin — see
[`supabase/README.md`](./supabase/README.md).

### 2. Environment

Copy keys from [`.env.example`](./.env.example) into the app files. They are git-ignored —
never commit them.

| File | Keys |
|------|------|
| `apps/mobile/.env` | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, optional `EXPO_PUBLIC_APP_FLAVOR` |
| `apps/web-admin/.env` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| root `.env` | service role, DB password, Xendit keys for scripts/hosted CLI |

Only the anon key belongs in `EXPO_PUBLIC_*` / `NEXT_PUBLIC_*`. The service role key is
server-only.

### 3. Web admin — http://localhost:3001

```bash
pnpm --filter @norte/web-admin dev
```

Sign in at `/login` with a user whose `profiles.role = 'admin'`
([first admin steps](./supabase/README.md#first-admin-user-web-admin)).

### 4. Mobile — one app, two flavors

```bash
pnpm --filter @norte/mobile dev:customer   # "Norte" — customer flow
pnpm --filter @norte/mobile dev:rider      # "Norte Rider" — rider flow
```

`EXPO_PUBLIC_APP_FLAVOR` selects the router group (`(customer)` / `(rider)`), app name, scheme
and bundle id (ADR-002). Expo Go is fine for screen/JS work; use an EAS dev build for
release-like testing of location and app identity (no `eas.json` committed yet).

Phone OTP needs the **Phone provider** enabled on the Supabase project (test OTP numbers are
enough locally) — see [`apps/mobile/README.md`](./apps/mobile/README.md).

### Checks before a PR

```bash
pnpm typecheck   # mobile, shared, web-admin
pnpm test        # @norte/shared domain tests (Vitest)
```

`pnpm dev` runs every package's `dev` task through Turborepo; prefer the per-app filters above
so you start only the surface you need.

## Monorepo

```
apps/mobile       Expo RN — customer + rider flavors
apps/web-admin    Next.js App Router — admin ops (port 3001)
packages/shared   @norte/shared — domain, PHASE1_BOGO, Zod, Vitest
supabase/         Postgres migrations + CLI workflow
```

## Contributing

[CONTRIBUTING.md](./CONTRIBUTING.md)
