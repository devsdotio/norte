# Norte — instructions for humans and coding agents

Read this file first. **`docs/`** is canonical. Tool-specific files (`CLAUDE.md`,
`.cursor/rules/`, `.claude/`) only point here (ADR-007).

## What we are building

Pasabuy + delivery for **Bogo (Phase 1)**. See `docs/PRODUCT.md`, `docs/PAYMENTS.md`, **`docs/PHASE1_LOCKED.md`** for locked numbers.

The original concept PDF ("Norte — Project Concept & Architecture Blueprint") differs from the
repo in several places. **`docs/BLUEPRINT_ALIGNMENT.md`** records each difference and whether it
is decided. Do not implement an **OPEN** row.

## Where we are — three files, three jobs

| File | Answers | Who updates |
|------|---------|-------------|
| `docs/team/WORKBOARD.md` | **Who is doing what right now**, what's next, what's blocked | Every session (`/handoff`) |
| `docs/team/sessions/*.md` | **What happened** in a given session — changes, decisions, loose ends | One new file per session |
| `docs/PHASE1_STATUS.md` | **What is done / partial / missing** per feature ID | When a feature changes state |

`docs/FEATURES.md` is the short ID tracker; keep it in step with `PHASE1_STATUS.md` in the same PR.
How the two-developer workflow works: `docs/team/README.md`. AI tooling guide: `docs/AI_WORKFLOW.md`.

## Read when…

Don't read every doc for every task. Load what the task touches:

| Task touches | Read |
|--------------|------|
| Any feature work | `docs/team/WORKBOARD.md`, the feature's row in `docs/PHASE1_STATUS.md` |
| Fares, caps, timeouts, commission | `docs/PHASE1_LOCKED.md`, `packages/shared/src/config/pilot-bogo.ts` |
| Money, float, settlement | `docs/PAYMENTS.md`, `packages/shared/src/domain/payments.ts` |
| Migrations, RLS, RPCs | `docs/DATABASE.md` (relevant section), ADR-016/018 in `docs/DECISIONS.md` |
| Realtime, GPS, polling, hot queries | `docs/SCALABILITY.md` |
| KYC / rider verification | ADR-017/018, `packages/shared/src/domain/kyc.ts`, `docs/COMPLIANCE.md` |
| New vertical / module | `docs/MODULES.md` |
| Tests, CI | `docs/TESTING.md` |
| Brand, colors, fonts | `docs/PRODUCT.md` → Brand, `packages/shared/src/brand/tokens.ts` |

## Find before you read (saves context)

Both devs run the same local tools, so use them before opening or grepping files:

- **Code / SQL / structure → the graph.** `graphify explain "<symbol or file>"`, `graphify path "A" "B"`,
  `graphify affected "X"` (what breaks if X changes), `graphify section "<doc heading>"`. Then read only the
  lines it points to. The graph lives in `graphify-out/` (git-ignored, rebuilt by git hooks; after other
  changes run `graphify update .` — free, no LLM). Ask with real names (`payments.ts`,
  `public.release_errand_float()`); free-text `graphify query` is keyword-based and weaker.
- **Docs → the `obsidian` MCP** (`search_notes`, `get_note_outline`, `read_note_lines`, read-only over `docs/`).
  Prefer an outline or line range over reading a whole doc. Edit docs with normal file edits.
- Put this section in the prompt of any subagent that explores code.
- Not installed? `node scripts/ai-setup.mjs` (or fall back to grep — never block on it).

## Repo map

| Path | Purpose |
|------|---------|
| `docs/team/` | **Two-dev coordination: WORKBOARD + session logs** |
| `docs/BLUEPRINT_ALIGNMENT.md` | PDF blueprint vs repo — decided and open differences |
| `docs/PHASE1_STATUS.md` | **Live status: done / next / gaps** |
| `docs/PILOT_CHECKLIST.md` | **Pilot pass/fail checks** (rider, customer, ops) |
| `docs/PHASE1_LOCKED.md` | **Locked pilot parameters** |
| `docs/PAYMENTS.md` | Settlement modes, float, commission, ledger |
| `docs/FEATURES.md` | Feature IDs + tracker (`[x]` = pilot-usable) |
| `docs/DATABASE.md` | **Postgres schema, indexes, RLS, money types** |
| `docs/SCALABILITY.md` | **Traffic tiers, Realtime, scale path** |
| `docs/TESTING.md` | Required tests policy |
| `docs/MODULES.md` | How to add verticals without spaghetti |
| `docs/AI_WORKFLOW.md` | Claude Code setup: skills, subagents, MCP, Obsidian |
| `apps/mobile` | Expo RN — one app "Norte", customer and rider sides (ADR-043) |
| `apps/web-admin` | Next.js admin (port 3001, service role server-only) |
| `packages/shared` | Domain + `PHASE1_BOGO` + **Vitest tests** |
| `supabase/migrations` | Migrations — head `20260121090000_pasakay_ride_permits.sql` (91 files; the two Pasakay migrations `20260120090000` and `20260121090000` (F4.1/F4.5, ADR-069 proposed) are on branch `feat/F4.1-pasakay-foundations` only, **not on hosted**; F1.15 a customer on hold cannot delete `20260119090000` on hosted 2026-12-28 with `delete-account` redeployed (PR #164); all 89 before them on hosted; F1.11 suspension cancels orders waiting for a rider `20260118090000` on hosted 2026-12-28 (PR #162); F9.1/F1.15 account deletion releases reward budget `20260117090000` on hosted 2026-12-28 (PRs #156, #157); F2.7 store ranking `20260116090000` on hosted 2026-12-28 (PR #153); F2.7 store directory `20260115090000` on hosted 2026-12-28 (PR #151); F7.4 problem reports `20260114090000` on hosted 2026-12-28 (PR #149; `send-push` and `purge-photos` redeployed); F5.3 customer follows their rider, `20260113090000` on hosted 2026-12-28 (PR #148); live updates through private Broadcast, ADR-067, `20260112090000` on hosted 2026-12-28 (PR #146); F6.3 PayMongo `20260111090000` on hosted 2026-12-28 (PR #141; `paymongo-*` functions deployed, Xendit functions removed); F7.9 admin finance `20260110090000` on hosted 2026-12-26; before it F7.8 admin monitoring `20260109090000` on hosted 2026-12-26; F1.16 KYC retention `20260108090000` on hosted 2026-12-25 (`purge-photos` redeployed); before it F7.7 photo retention `20260107090000` and F1.15 account deletion `20260106090000` on hosted 2026-12-25 (both functions deployed); before them the last 7, `20260103093000`–`20260105090000` — audit fixes of 2026-12-21, F6.3 Xendit top-ups, F7.5 fare change confirmation — on hosted 2026-12-24; the rest on hosted — F9.1 vouchers pushed 2026-12-21, hardening 2026-12-22, audit fixes 2026-12-23) |
| `supabase/functions` | Edge Functions — `kyc-upload` validates/re-encodes KYC images; `send-sms` is Auth's Send SMS Hook → Semaphore (ADR-041); `send-push` sends queued pushes through Expo (ADR-032); `paymongo-topup`, `paymongo-webhook` and `paymongo-reconcile` run rider online top-ups: GCash, Maya, QR Ph (ADR-066, replaced Xendit); `ride-permit-upload` checks and re-encodes Pasakay ride permit photos (F4.1; **not deployed**; shares `_shared/kyc-image.ts` with `kyc-upload`, which must be redeployed with it) |
| `.claude/` | Claude Code skills, subagents, hooks, permissions, `mcp/` launchers |
| `graphify-out/` | Local knowledge graph (git-ignored; `node scripts/ai-setup.mjs` builds it) |

## Non-negotiables

1. Import domain rules from **`@norte/shared`** — never duplicate settlement/float logic in apps.
2. **Tests with domain changes** — update `*.test.ts` in the same PR (ADR-012).
3. **Configurable pilot** — use `PHASE1_BOGO` / zone DTO, not magic numbers in UI.
4. Float vs commission credit stay separate (ADR-009, ADR-028).
5. Extend product via `docs/MODULES.md` checklist (enum → schema → test → migration → UI module).
6. Phase 1: Pabili + Padeliver, plus Pasakay (rides) switched off per zone until permits (ADR-069); Bogo zone first.
7. **DB / migrations** follow `docs/DATABASE.md`; capacity-sensitive features follow `docs/SCALABILITY.md`.
8. Trust and money state change only through `SECURITY DEFINER` RPCs, never client table writes (ADR-016).
9. **Never break what works:** add tests for new behaviour; edit an existing test only when its behaviour was deliberately changed, and log it in `docs/team/TEST_CHANGES.md` (`docs/TESTING.md`).
10. **Claim before you build:** put your feature ID on `docs/team/WORKBOARD.md` before starting, so the other dev doesn't duplicate it.
11. **PRs go to `staging`:** branch from `origin/staging` and open every PR with `--base staging`. Only a `staging` → `main` PR merges into `main` (ADR-052).
12. **Commit and PR messages** follow `CONTRIBUTING.md`: `type(scope): what changed`, and a PR says what changes, what was
    checked and what was not.

## Commands

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm verify                               # before a PR: what CI used to run + admin and app builds (CI is by hand only, ADR-047)
pnpm check:tests                          # existing tests still in place
pnpm test:functions                       # Edge Function logic (Node 22.18+)
node scripts/ai-setup.mjs                 # once per dev: graphify + knowledge graph + git hooks (free)
npx supabase test db                      # SQL tests (local stack, Docker)
pnpm test:db:hosted                       # SQL tests on the linked hosted project, rolled back (no Docker)

pnpm --filter @norte/web-admin dev        # admin → http://localhost:3001
pnpm --filter @norte/mobile live         # the Norte app on hosted Supabase
pnpm --filter @norte/mobile dev          # the Norte app, prototype (fake backend)
npx supabase migration list --linked      # hosted vs local migrations
npx supabase db push --linked             # apply migrations to hosted (after test:db:hosted)
npx supabase db reset                     # local DB (Docker, optional)
```

Env files, migrations, storage buckets, the first admin user, all scripts and config files:
**`README.md` → Run the projects**.

## When unsure

Check `PHASE1_LOCKED.md` before inventing fares, caps, or flows. Check `BLUEPRINT_ALIGNMENT.md`
before following anything from the concept PDF.

If code and docs disagree, treat the docs as authoritative and fix the drift in the same PR —
`docs/PHASE1_STATUS.md` and `docs/FEATURES.md` are the two files most likely to go stale.
