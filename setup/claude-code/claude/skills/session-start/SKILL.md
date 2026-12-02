---
name: session-start
description: Start a Norte work session — read the WORKBOARD and recent session logs, check what the other developer is doing, and agree on one feature ID to work on. Use at the beginning of every session or after /clear.
---

# Session start

The SessionStart hook has usually already printed the WORKBOARD and the latest session logs. If
they are not in context, read `docs/team/WORKBOARD.md` and the three newest files in
`docs/team/sessions/` (skip `_TEMPLATE.md`).

1. Run `git status` and `git branch --show-current`. Note uncommitted work and the branch.
2. Run `git log --oneline -10` and `git fetch --quiet && git log --oneline HEAD..@{u} 2>/dev/null`
   to see whether the other dev pushed anything not yet pulled. If so, tell the developer to pull first.
3. From the WORKBOARD, identify:
   - what **this** developer has in progress (ask who they are if unclear — Dev A or Dev B),
   - what the **other** developer has claimed (do not touch those feature IDs),
   - anything under **Blocked / needs the other dev** or a **"For <name>"** section addressed to this developer.
4. If the developer hasn't said what to work on, propose the top unclaimed item from **Up next**
   and say in one line why. If it touches an **OPEN** row in `docs/BLUEPRINT_ALIGNMENT.md`, say so and stop.
5. Read only that feature's row in `docs/PHASE1_STATUS.md` plus the docs listed for it in the
   "Read when…" table in `AGENTS.md`.

Reply with a short brief (≤10 lines): branch, what's in flight for both devs, messages for this
dev, the proposed feature and its current status. Then suggest `/feature-start <ID>` if it's new work.
