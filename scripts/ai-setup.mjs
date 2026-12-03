#!/usr/bin/env node
// One-time (and safe to re-run) AI tooling setup for each dev. Everything here is free and local.
//   node scripts/ai-setup.mjs            # check tools, install graphify, build graph, add git hooks
//   node scripts/ai-setup.mjs --check    # only report what's missing
// See docs/AI_WORKFLOW.md → "Shared context: Obsidian + graphify".
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const checkOnly = process.argv.includes("--check");
const isWin = process.platform === "win32";
const run = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, { cwd: root, encoding: "utf8", shell: isWin, ...opts });
const has = (cmd) => run(cmd, ["--version"]).status === 0;
const ok = (m) => console.log(`  ✓ ${m}`);
const todo = (m) => console.log(`  ✗ ${m}`);
let missing = 0;

console.log("Norte AI setup\n");

// 1. Node for the obsidian MCP server (MCPVault needs >= 22.12)
const [maj, min] = process.versions.node.split(".").map(Number);
if (maj > 22 || (maj === 22 && min >= 12)) ok(`Node ${process.versions.node}`);
else (missing++, todo(`Node ${process.versions.node} — the obsidian MCP needs >= 22.12`));

// 2. uv → graphify
if (!has("uv")) {
  missing++;
  todo("uv not found. Install it, then re-run this script:");
  console.log(isWin ? "      winget install astral-sh.uv" : "      curl -LsSf https://astral.sh/uv/install.sh | sh");
} else {
  ok("uv");
  if (!has("graphify")) {
    if (checkOnly) (missing++, todo("graphify not installed"));
    else {
      console.log("  … installing graphify (uv tool install graphifyy[sql])");
      const r = run("uv", ["tool", "install", "graphifyy[sql]"], { stdio: "inherit" });
      if (r.status !== 0) (missing++, todo("graphify install failed"));
    }
  }
  if (has("graphify")) ok(`graphify ${run("graphify", ["--version"]).stdout.trim().split(/\s+/).pop()}`);
}

// 3. Build the graph (AST + markdown structure only: no LLM, no API key, ~30 s)
if (has("graphify")) {
  const graph = join(root, "graphify-out", "graph.json");
  if (checkOnly) existsSync(graph) ? ok("graph built") : (missing++, todo("graph not built"));
  else {
    console.log("  … building knowledge graph (graphify update .)");
    const r = run("graphify", ["update", "."], { stdio: "inherit", env: { ...process.env, GRAPHIFY_BACKEND: "none" } });
    r.status === 0 ? ok("graph built → graphify-out/") : (missing++, todo("graph build failed"));

    // 4. Git hooks keep it fresh after commit / checkout / pull (local to this clone, not committed)
    const h = run("graphify", ["hook", "install"]);
    h.status === 0 ? ok("git hooks: graph rebuilds on commit, checkout and merge") : todo("graphify hook install failed");
  }
}

// 5. Obsidian (optional for the AI — it's the human view of docs/)
console.log("\nObsidian (optional, for you): Open folder as vault → <repo>/docs. Shared settings are in docs/.obsidian/.");
console.log("In Claude Code: run /mcp once and approve the `obsidian` server.\n");
console.log(missing ? `${missing} item(s) need attention.` : "All set.");
process.exit(missing && checkOnly ? 1 : 0);
