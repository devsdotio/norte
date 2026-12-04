#!/usr/bin/env node
// SessionStart hook: prints team context so every Claude Code session starts with
// the WORKBOARD and the latest session logs. Stdout is added to Claude's context.
// Plain Node, no dependencies — works on Windows (Git Bash / PowerShell) and macOS/Linux.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const teamDir = join(root, "docs", "team");
const sessionsDir = join(teamDir, "sessions");
const MAX_LOG_CHARS = 2500; // keep the injected context small

const out = [];
const sh = (cmd) => {
  try {
    return execSync(cmd, { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
};

const branch = sh("git branch --show-current");
const dirty = sh("git status --porcelain").split("\n").filter(Boolean).length;
out.push(`# Norte session context`);
out.push(`Branch: ${branch || "(unknown)"} · uncommitted files: ${dirty}`);
const recent = sh("git log --oneline -5");
if (recent) out.push(`Recent commits:\n${recent}`);

const board = join(teamDir, "WORKBOARD.md");
if (existsSync(board)) out.push(`\n---\n${readFileSync(board, "utf8").trim()}`);

if (existsSync(sessionsDir)) {
  const logs = readdirSync(sessionsDir)
    .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
    .sort()
    .reverse()
    .slice(0, 3);
  for (const f of logs) {
    let body = readFileSync(join(sessionsDir, f), "utf8").trim();
    if (body.length > MAX_LOG_CHARS) body = body.slice(0, MAX_LOG_CHARS) + "\n…(truncated — read the file for more)";
    out.push(`\n---\n## Session log: ${f}\n${body}`);
  }
}

// Knowledge graph (graphify, local + free). One line only — the rules live in AGENTS.md.
const report = join(root, "graphify-out", "GRAPH_REPORT.md");
if (existsSync(report)) {
  const built = (readFileSync(report, "utf8").match(/Built from commit: `([0-9a-f]+)`/) || [])[1];
  const head = sh("git rev-parse --short=8 HEAD");
  const stale = built && head && !head.startsWith(built) && !built.startsWith(head);
  out.push(
    `\n---\nKnowledge graph: graphify-out/graph.json (built from ${built || "?"}${stale ? `, HEAD is ${head} — run \`graphify update .\` first` : ", current"}). ` +
      `Use \`graphify explain "<symbol or file>"\` / \`graphify path "A" "B"\` / \`graphify section "<heading>"\` before wide greps. ` +
      `Docs search: the \`obsidian\` MCP (search_notes, read-only over docs/).`,
  );
} else {
  out.push(`\n---\nNo knowledge graph yet — run \`node scripts/ai-setup.mjs\` once (free, local).`);
}

out.push(
  `\n---\nReminder: claim a feature on the WORKBOARD before building; run /handoff before ending. ` +
    `Don't implement OPEN rows in docs/BLUEPRINT_ALIGNMENT.md.`,
);
process.stdout.write(out.join("\n") + "\n");
