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
| `.claude/rules/*.md` | Path-scoped rules per topic (database, api-design, security, payments, testing, scalability, ui, docs): each loads only when Claude opens a file its `paths:` globs match, and points at the canonical doc | yes |
| `.claude/agents/*` | Subagents: `rls-reviewer` (migrations/RLS), `doc-drift-auditor` (docs vs code) | yes |
| `.mcp.json` | Project MCP servers: Supabase (read-only, project-scoped), Context7 (library docs), Obsidian vault (read-only over `docs/`) | yes |
| `.claude/mcp/obsidian-vault.mjs` | Cross-platform launcher for the Obsidian MCP (MCPVault, pinned version) | yes |
| `.claude/skills/graphify/` | `/graphify` skill — loads only when you type it (`disable-model-invocation`) | yes |
| `scripts/ai-setup.mjs`, `.graphifyignore` | One-command per-dev setup; paths the graph skips | yes |
| `docs/.obsidian/{app,templates,graph}.json` | Shared Obsidian settings (markdown links, templates folder, graph colours) | yes |
| `graphify-out/` | Local knowledge graph, rebuilt by git hooks | **no** (git-ignored) |
| `.claude/settings.local.json`, `CLAUDE.local.md` | Your personal overrides | **no** (git-ignored) |
| `.cursor/rules/`, `.freebuff/` | Other tools — they point at `AGENTS.md` too | yes / partly |

## First-time install (each dev, once)

`.claude/`, `.mcp.json` and the PR template were delivered in `setup/claude-code/` because they
couldn't be written remotely. From the repo root:

```bash
node setup/claude-code/install.mjs      # copies into .claude/, .mcp.json, .github/
```

Then commit those paths once (the second dev just pulls). After that `setup/claude-code/` can be deleted.

Then each dev, once (free, local, safe to re-run):

```bash
node scripts/ai-setup.mjs      # checks Node >= 22.12 + uv, installs graphify, builds the graph, adds git hooks
claude                         # then /mcp → approve `obsidian`
```

Needs [uv](https://docs.astral.sh/uv/) (`winget install astral-sh.uv` on Windows). `--check` only reports.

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
| **obsidian** ([MCPVault](https://github.com/bitbonsai/mcpvault), MIT, free) | BM25 search, outlines, line ranges, frontmatter/tags over `docs/` — finds the right section without reading whole docs. Obsidian need not be running; no plugin. **Read-only**: doc edits stay normal file edits in git | Node >= 22.12; approve on first `claude` start |

Read-only is intentional: schema changes go through migrations in git so both devs (and CI) see
them. If you ever need write access, add it in your own `.claude/settings.local.json` /
user-scope MCP config, never in the shared `.mcp.json`.

Worth adding later: **GitHub** MCP (PR review, issues) once the remote is renamed from `sugo`;
**Sentry** MCP once Sentry is configured.

## Shared context: Obsidian + graphify

Goal: both devs (and both AIs) read **the same small set of markdown files** and find code through
**the same index**, so no session re-reads the repo from scratch and work doesn't drift from the plan.
Everything here is free and runs locally.

| Layer | What | Who reads it |
|-------|------|--------------|
| Shared memory | `docs/` in git — WORKBOARD, session logs, status, ADRs, locked numbers | Humans in Obsidian; AIs via files + the `obsidian` MCP |
| Code map | `graphify-out/graph.json` — functions, imports, SQL RPCs, doc headings (~2k nodes) | AIs via `graphify explain / path / affected / section`; humans via `graphify-out/graph.html` |
| Guard rails | `AGENTS.md`, `PHASE1_LOCKED.md`, OPEN rows in `BLUEPRINT_ALIGNMENT.md` | Every AI tool, every session |

The SessionStart hook adds one line saying whether the graph is current (built-from commit vs HEAD).

### graphify (code map)

- Built by `graphify update .` — tree-sitter AST for TS/TSX/JS/SQL plus markdown headings. **No LLM, no API key, 0 tokens**, about 30 s.
- Git hooks (installed by `ai-setup`) rebuild it after commit, checkout and merge, so `git pull` keeps it fresh.
- **Not committed:** `graph.json` is ~2 MB and rewritten whole on every build, so two devs committing it would conflict on every pull. Each machine builds the same graph from the same commit instead.
- Ask with real names: `graphify explain "payments.ts"`, `graphify affected "public.release_errand_float()"`, `graphify path "kyc-upload.ts" "riders-table.tsx"`. Free-text `graphify query` is keyword matching in this mode and often misses.
- `/graphify` (the full skill, ~50 KB) adds LLM-extracted concepts from the docs. It spends **your Claude usage**, so run it only deliberately; the AST graph covers daily work.
- Optional: `graphify export obsidian --dir graphify-out/obsidian` makes a *separate* vault of the code graph. Never point it at `docs/` — it writes one note per node.

### Obsidian (human view of the same docs)

1. Obsidian → *Open folder as vault* → the repo's **`docs/`** folder (not the repo root — that would index `node_modules`).
2. Shared settings arrive with `git pull` (`docs/.obsidian/app.json`, `templates.json`, `graph.json`): markdown links instead of `[[wikilinks]]` (they render on GitHub and every AI follows them), templates from `team/sessions`, graph colours for sessions / team / decisions / status. Everything else in `docs/.obsidian/` (workspace, plugins, theme) stays per-user and git-ignored.
3. Pin [`00-INDEX.md`](./00-INDEX.md) as the home note; use graph view and backlinks to move between ADRs, features and session logs.
4. Write session logs from `team/sessions/_TEMPLATE.md` (Templates core plugin) and fill the `features:` frontmatter — the `obsidian` MCP searches frontmatter, and Dataview (optional) can list sessions per feature ID.

### Keeping sessions on target

- `/session-start` → **one** feature ID; `/handoff` → write what changed for the other dev. Those two files are what stop drift; the graph only makes finding things cheaper.
- Decisions go into `DECISIONS.md` (ADR) or `BLUEPRINT_ALIGNMENT.md`, not only into a chat. If it isn't in `docs/`, the other dev's AI doesn't know it.

## Other AI tools

Cursor, Freebuff, Codex etc. read `AGENTS.md` (Cursor via `.cursor/rules/norte-project.mdc`). They
don't run Claude's hooks or skills, so when using them: read `docs/team/WORKBOARD.md` yourself at
the start and fill `docs/team/sessions/_TEMPLATE.md` at the end.
