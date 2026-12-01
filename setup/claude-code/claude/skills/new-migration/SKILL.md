---
name: new-migration
description: Create a Norte Supabase migration that follows docs/DATABASE.md and ADR-016 — correct filename, money in centavos, RLS on every table, RPC-only writes for trust/money state, indexes for hot paths, and matching shared types/tests. Use whenever adding or changing tables, policies, RPCs, buckets or cron jobs.
argument-hint: <short description, e.g. "padeliver seller proof">
---

# New migration: $ARGUMENTS

1. List `supabase/migrations/` and read the newest two files to match style. Name the new file
   `YYYYMMDDHHMMSS_<snake_case_description>.sql` with a timestamp later than the current head.
2. Read the relevant sections of `docs/DATABASE.md` (grep for the table names) and ADR-014/016/018 in `docs/DECISIONS.md`.
3. Rules to apply:
   - Money is `bigint` **centavos**, never `numeric` pesos or floats.
   - Every new table: `enable row level security` + explicit policies per role (customer / rider / admin).
   - Trust and money state (KYC status, tier, float, settlement, wallet) change **only** through
     `SECURITY DEFINER` functions with `set search_path = ''`, which validate `auth.uid()`; revoke
     internal helpers from `PUBLIC`. No client `UPDATE` grants on those columns.
   - PostGIS types schema-qualified (`extensions.geography`) as in `20251128150000_*`.
   - Hot-path queries get an index (GIST for geography, partial indexes for `online`/active states) or a note on why not.
   - Idempotent where reasonable (`if not exists`, `create or replace`).
4. Mirror enums/shapes in `packages/shared/src/domain/` (+ Vitest test) in the same change.
5. Verify locally if Docker is available: `npx supabase db reset`. Report the real result.
6. Run the `rls-reviewer` subagent on the new file and fix what it flags.
7. Update `docs/DATABASE.md` → "Implementation status (migrations)", the migration count/head in
   `AGENTS.md` and `docs/PHASE1_STATUS.md`, and note "apply migration <file>" under **For <other dev>** at handoff.
