---
name: feature-start
description: Begin work on a Norte feature by its ID (e.g. F3.1) — check it isn't claimed, create the branch, claim it on the WORKBOARD, and load only the context that feature needs, ending with a short plan. Use when the developer says "start F2.4", "let's build Padeliver", etc.
argument-hint: <feature ID, e.g. F3.1>
---

# Feature start: $ARGUMENTS

1. Find `$ARGUMENTS` in `docs/FEATURES.md` and `docs/PHASE1_STATUS.md`. If the ID doesn't exist, stop and ask.
2. Check `docs/team/WORKBOARD.md`. If the other developer has it in progress, stop and say so.
3. Check `docs/BLUEPRINT_ALIGNMENT.md`. If the feature depends on an **OPEN** row, stop and ask
   the developer to decide it first.
4. Check the phase. Phase 2 features (Sakay/Barkada, F2.7, F3.5) need `docs/COMPLIANCE.md` gates — confirm with the developer before starting.
5. Branch: `git switch -c feat/<ID>-<short-kebab-name>` from an up-to-date `origin/staging` (`git fetch origin` first; its PR will target `staging`, ADR-052) (ask before
   switching if there is uncommitted work).
6. Claim it: add a line to this developer's block on the WORKBOARD (`<ID> · <branch> · started · <note>`).
7. Load context — only what this feature touches (see "Read when…" in `AGENTS.md`). Find existing
   code with Grep/Explore rather than reading whole folders. For DB work, read only the relevant
   section of `docs/DATABASE.md` and the latest migrations touching the same tables.
8. Follow the `docs/MODULES.md` order: shared enum/schema → Vitest test → migration + RLS/RPC → UI.
9. Reply with a plan of 3–8 steps, the files you expect to touch, the tests you'll add, and any
   question that would change the plan. Wait for a go-ahead if the plan includes a migration.
