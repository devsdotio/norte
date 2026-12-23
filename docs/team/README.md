# Team coordination (2 developers + their AI agents)

Norte is built by two developers, each pairing with an AI (Claude Code, Cursor, Freebuff…).
Neither AI can see the other's chat. **This folder is the shared memory between them.**
Everything here is plain markdown in git, so it travels with `git pull` and opens in Obsidian.

## The three layers

| Layer | File | Lifetime | Answers |
|-------|------|----------|---------|
| **Now** | `WORKBOARD.md` | Overwritten constantly | Who is on what, what's next, what's blocked |
| **History** | `sessions/YYYY-MM-DD-<dev>-<topic>.md` | Append-only, one file per session | What changed, what was decided, what's left dangling |
| **Truth** | `../PHASE1_STATUS.md` + `../FEATURES.md` | Updated when a feature changes state | What is done / partial / missing |

Durable product/architecture decisions still go to `../DECISIONS.md` as ADRs — a session log
may *mention* a decision, but the ADR is where it lives.

## Rules that keep it conflict-free

1. **Each dev owns their own WORKBOARD section.** Only edit your own "In progress" block. The
   shared "Up next" and "Blocked / needs the other dev" lists are append-or-strike-through only.
2. **One session file per session, never edit someone else's.** Per-file naming means two people
   never touch the same log file, so merges don't conflict.
3. **Claim before you build.** Add the feature ID to your "In progress" block and push (a
   docs-only commit is fine) before starting a feature. CI skips markdown-only PRs.
4. **Hand off before you stop.** Run `/handoff` in Claude Code (or follow `sessions/_TEMPLATE.md`
   by hand). Commit it with your work or as its own `docs(team): handoff` commit.
5. **Pull before you start.** `git pull` → `/session-start`. The hook shows you the board.
6. **Every PR targets `staging`.** Feature, fix and docs branches start from `origin/staging` and open their PR with
   `--base staging`. `main` takes PRs from `staging` only, when a set of changes is ready to release (ADR-052).

## Daily flow

```
git pull                    # git hooks rebuild the code graph (graphify)
claude                      # SessionStart hook prints the WORKBOARD + last 3 session logs
/session-start              # pick / confirm a feature ID, check for conflicts
/feature-start F3.1         # branch, claim on WORKBOARD, load just that feature's context
...work...
/handoff                    # session log + WORKBOARD update + doc drift check
git add -A && git commit && git push
```

## Talking to the other dev's AI

Write to `WORKBOARD.md → Blocked / needs the other dev`, or put a **"For <dev>"** section in your
session log. Their `SessionStart` hook surfaces it on their next session automatically.
