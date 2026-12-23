# Claude Code — Norte

@AGENTS.md

## Session protocol (two developers + their AIs share this repo)

A `SessionStart` hook (`.claude/hooks/session-context.mjs`) prints the WORKBOARD and the latest
session logs into your context. Use them — don't re-derive project state from scratch.

1. **Start:** run `/session-start`. Confirm which feature ID you're on and that the other dev
   hasn't claimed it on `docs/team/WORKBOARD.md`.
2. **Work:** one feature ID per branch (`feat/F3.1-padeliver-pin`), cut from `origin/staging`; its PR targets
   `staging`, never `main` (ADR-052). Load only the docs that feature
   needs — see "Read when…" in `AGENTS.md`. Don't bulk-read `docs/`.
3. **End:** run `/handoff` before stopping, before `/clear`, or when context gets long. It writes a
   session log and updates the WORKBOARD so the other dev's AI knows what changed.

## Context hygiene

- `docs/DATABASE.md`, `docs/SCALABILITY.md`, `pnpm-lock.yaml` and migrations are large — grep, then read sections.
- Broad "where is X?" searches → the Explore subagent, so file dumps stay out of the main context.
- Before merging a migration or RLS change → the `rls-reviewer` subagent on the diff.
- After a feature lands → `/doc-sync` (or the `doc-drift-auditor` subagent) to keep status docs honest.
- Never read `.env`, `apps/*/.env`, or `supabase/.temp/` (secrets; denied in `.claude/settings.json`).

## Product decisions in flight

`docs/BLUEPRINT_ALIGNMENT.md` lists where the PDF blueprint and the repo disagree. Rows marked
**OPEN** are not decided — don't implement either side of an open row without asking the developer.
