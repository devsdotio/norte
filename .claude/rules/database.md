---
paths:
  - "supabase/migrations/**/*.sql"
  - "supabase/tests/**/*.sql"
  - "supabase/seed.sql"
  - "supabase/config.toml"
---

# SQL: migrations, RPCs, RLS

Canonical: `docs/DATABASE.md` (grep a section). Start new files with the `new-migration` skill.

- Functions are redefined with `create or replace` across files: the newest file holds the live one.
  Never edit a migration already on hosted; add a new one and update the head named in `AGENTS.md`.
- `SECURITY DEFINER`: `set search_path`, check `auth.uid()` / role / ownership first, never trust a
  user id or amount the caller passes.
- Grant explicitly; revoke internals from `public, anon, authenticated` (revoking `PUBLIC` alone isn't
  enough). Only `support_contact()` is `anon`. New function → entry in `permission_matrix.test.sql`.
- State changes: lock the row `for update` or guard `where status = …`; 0 rows = conflict. Money moves
  write a ledger row in the same transaction and are safe to retry. Release float with the terminal status.
- New raised message → friendly copy in `apps/mobile/src/lib/friendly-errors.ts` (or `rider-errors.ts`)
  and `apps/web-admin/src/lib/friendly-error.ts`.
- `bigint` centavos, `timestamptz` UTC, `geography(Point,4326)` + `ST_DWithin`. RLS on every table,
  `(select auth.uid())` in policies. No HTTP in a transaction (`pg_net` queues only).
- Hot-path query → `EXPLAIN (ANALYZE, BUFFERS)` in the PR, budgets in `docs/SCALABILITY.md`.
- SQL tests: never `COMMIT`, fixed UUIDs, `639990…` phones. Before merge: `rls-reviewer` subagent,
  `node scripts/test-db-hosted.mjs --with-migration <file>`, then `npx supabase db push --linked`.
