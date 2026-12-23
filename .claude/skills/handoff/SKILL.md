---
name: handoff
description: End a Norte work session — write a session log in docs/team/sessions, update the developer's block on the WORKBOARD, and sync feature status docs, so the other developer's AI knows what changed. Use before stopping, before /clear, or when context is getting long.
---

# Handoff

Goal: a teammate's AI, starting cold tomorrow, can continue from your notes alone.

1. **Gather facts, don't recall them.** Run `git status`, `git diff --stat`, `git log --oneline` for
   commits on this branch since it left `staging` (`git log --oneline origin/staging..HEAD`). List new migrations
   (`git diff --name-only origin/staging -- supabase/migrations`).
2. **Verify.** Run `pnpm typecheck` and `pnpm test` unless the session only touched markdown.
   Record the real result (test count, failures). Never write "tests pass" without running them.
3. **Write the session log** at `docs/team/sessions/<YYYY-MM-DD>-<dev>-<short-topic>.md` using
   `docs/team/sessions/_TEMPLATE.md`. Use today's date and the developer's name (ask if unknown).
   Be concrete: file paths, RPC names, migration filenames. Put anything the other dev must act on
   (new env var, migration to apply, changed RPC signature) under **For <other dev>**.
4. **Update `docs/team/WORKBOARD.md`:**
   - edit **only this developer's** "in progress" block,
   - move finished items to **Recently finished** (one line, date · dev · what), trim entries older than ~2 weeks,
   - strike through (`~~ ~~`) finished items in **Up next**, never delete the other dev's lines,
   - update **Last updated**.
5. **Status drift.** If a feature changed state (⬜→🔧→✅), update its row in `docs/PHASE1_STATUS.md`
   and the matching `[ ]/[~]/[x]` in `docs/FEATURES.md`. `[x]` only when pilot-usable, not SQL-only.
   If a new migration landed, update the migration count/head in `AGENTS.md` and `PHASE1_STATUS.md`.
6. If a product or architecture decision was made, draft an ADR in `docs/DECISIONS.md` and ask the developer to confirm it.
7. Show the developer the diff of the docs you touched and suggest a commit message
   (`docs(team): handoff <topic>` or include in the feature commit). Do not commit or push unless asked.
