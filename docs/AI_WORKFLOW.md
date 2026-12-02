# AI-assisted development workflow

How the two of us use Claude Code (and other agents) on Norte without stepping on each other or
burning context. Coordination rules: [`team/README.md`](./team/README.md).

## What's in the repo

| Path | What it does | Committed? |
|------|--------------|-----------|
| `AGENTS.md` | Canonical instructions for **every** AI tool + humans | yes |
| `CLAUDE.md` | Claude Code entry: imports `AGENTS.md` (`@AGENTS.md`) + session protocol | yes |
| `.claude/settings.json` | Shared permissions (auto-allow typecheck/test/git read; ask before db reset/push; **deny reading `.env`**) + SessionStart hook | yes |
| `.claude/hooks/session-context.mjs` | Prints WORKBOARD + last 3 session logs + branch into every new session | yes |
| `.claude/skills/*` | Slash commands: `/session-start`, `/feature-start F3.1`, `/new-migration`, `/doc-sync`, `/handoff` | yes |
| `.claude/agents/*` | Subagents: `rls-reviewer` (migrations/RLS), `doc-drift-auditor` (docs vs code) | yes |
| `.mcp.json` | Project MCP servers: Supabase (read-only, project-scoped), Context7 (library docs) | yes |
| `.claude/settings.local.json`, `CLAUDE.local.md` | Your personal overrides | **no** (git-ignored) |
| `.cursor/rules/`, `.freebuff/` | Other tools — they point at `AGENTS.md` too | yes / partly |

## First-time install (each dev, once)

`.claude/`, `.mcp.json` and the PR template were delivered in `setup/claude-code/` because they
couldn't be written remotely. From the repo root:

```bash
node setup/claude-code/install.mjs      # copies into .claude/, .mcp.json, .github/
```

Then commit those paths once (the second dev just pulls). After that `setup/claude-code/` can be deleted.

## A normal session

```
git pull
claude
> /session-start                 # board + messages from the other dev, pick a feature
> /feature-start F2.4            # branch, claim, load only F2.4's context, plan
  ...build...
> /new-migration settlement mode eligibility   # if DB work; runs rls-reviewer at the end
> /handoff                       # session log + WORKBOARD + status docs
> /clear                         # start the next task with a clean context
```

## Context usage — the rules that matter

1. **One feature per session.** When you switch features, `/handoff` then `/clear`. Old file
   contents from the last task are the main thing that crowds out the current one.
2. **Don't preload docs.** `CLAUDE.md` deliberately no longer lists six docs to read up front;
   `AGENTS.md` has a "Read when…" table so the agent loads only what the task touches.
3. **Big files → grep.** `DATABASE.md` (13 KB), `SCALABILITY.md`, migrations and `pnpm-lock.yaml`
   should be searched, not read whole.
4. **Delegate wide searches.** "Where do we reserve float?" → Explore subagent; "are docs stale?" →
   `doc-drift-auditor`. Their file dumps stay in *their* context; you get the conclusion.
5. **Handoff notes replace re-discovery.** A good session log saves the next session 20–50k tokens
   of re-reading. Write them for a reader with zero context.
6. **`/compact` with a focus** if a session must continue: `/compact keep F2.4 plan, changed files, failing test`.

## MCP servers

| Server | Why | Setup (each dev, once) |
|--------|-----|------------------------|
| **Supabase** (remote, `read_only=true`, scoped to one project) | Agent can inspect real schema, policies, logs, advisors, Edge Function list — and check that the hosted DB matches `supabase/migrations` | Set env var `SUPABASE_PROJECT_REF` (Project ID from Supabase settings — use **staging/dev**, not production). Start `claude`, run `/mcp` → supabase → Authenticate (OAuth in browser). |
| **Context7** | Up-to-date docs for Expo SDK, Expo Router, Supabase JS, Next.js 15, PostGIS — avoids stale API guesses | Nothing; approve it on first `claude` start |

Read-only is intentional: schema changes go through migrations in git so both devs (and CI) see
them. If you ever need write access, add it in your own `.claude/settings.local.json` /
user-scope MCP config, never in the shared `.mcp.json`.

Worth adding later: **GitHub** MCP (PR review, issues) once the remote is renamed from `sugo`;
**Sentry** MCP once Sentry is configured.

## Obsidian

You don't need an Obsidian MCP server: the notes already live in the repo, and Claude Code reads
markdown files directly. Obsidian is the **human** front end to the same files.

1. Obsidian → *Open folder as vault* → choose the repo's **`docs/`** folder (not the repo root —
   that would index `node_modules`).
2. Open [`00-INDEX.md`](./00-INDEX.md) as the home note; pin it.
3. Use the graph / backlinks to navigate ADRs, features and session logs.
4. Settings → Files & Links: turn **off** "Use [[Wikilinks]]" so new links stay standard markdown
   (`[text](./file.md)`) — they render on GitHub and every AI tool can follow them.
5. `.obsidian/` workspace files are git-ignored; commit nothing from it unless you both agree on shared settings.

Good Obsidian habits for this repo: write session logs from `team/sessions/_TEMPLATE.md`
(Templates core plugin → template folder `team/sessions`), and use the frontmatter `features:` field
so Dataview (optional plugin) can list every session per feature ID.

## Other AI tools

Cursor, Freebuff, Codex etc. read `AGENTS.md` (Cursor via `.cursor/rules/norte-project.mdc`). They
don't run Claude's hooks or skills, so when using them: read `docs/team/WORKBOARD.md` yourself at
the start and fill `docs/team/sessions/_TEMPLATE.md` at the end.
