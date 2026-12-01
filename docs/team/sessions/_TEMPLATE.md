---
date: YYYY-MM-DD
dev: <name>
agent: claude-code | cursor | freebuff | none
branch: feat/Fx.y-short-name
features: [Fx.y]
---

# <Topic in a few words>

## Goal
One or two sentences: what this session set out to do.

## Done
- What changed, with file paths. Migrations by filename. RPCs by name.

## Decisions
- Small decisions made while coding (naming, a default, a trade-off). Anything bigger → ADR in `docs/DECISIONS.md`, linked here.

## Not done / loose ends
- What's half-finished, what's untested, what you'd do next.

## Verification
- Commands run and results (`pnpm typecheck`, `pnpm test` — N tests, local `supabase db reset`, device test…).

## For <other dev>
- Anything they need to know before touching related code: new env var, migration to apply, changed RPC signature, merge-order dependency.
