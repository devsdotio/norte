#!/usr/bin/env node
// One-time installer for the Claude Code workflow files.
// Run from the repo root:  node setup/claude-code/install.mjs
// Copies:  claude/      -> .claude/
//          mcp.json     -> .mcp.json
//          github/*     -> .github/
// Existing files are kept unless you pass --force. Nothing is deleted.
import { cpSync, existsSync, mkdirSync, readdirSync, statSync, copyFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const force = process.argv.includes("--force");
const written = [];
const skipped = [];

function copyTree(src, dest) {
  for (const name of readdirSync(src)) {
    const s = join(src, name);
    const d = join(dest, name);
    if (statSync(s).isDirectory()) {
      mkdirSync(d, { recursive: true });
      copyTree(s, d);
    } else {
      copyOne(s, d);
    }
  }
}
function copyOne(s, d) {
  if (existsSync(d) && !force) {
    skipped.push(relative(root, d));
    return;
  }
  mkdirSync(dirname(d), { recursive: true });
  copyFileSync(s, d);
  written.push(relative(root, d));
}

copyTree(join(here, "claude"), join(root, ".claude"));
copyOne(join(here, "mcp.json"), join(root, ".mcp.json"));
// The PR template is an edited version of the existing one, so always replace it.
mkdirSync(join(root, ".github"), { recursive: true });
cpSync(join(here, "github", "pull_request_template.md"), join(root, ".github", "pull_request_template.md"));
written.push(".github/pull_request_template.md");

console.log("Installed:\n  " + written.join("\n  "));
if (skipped.length) console.log("\nKept existing (re-run with --force to overwrite):\n  " + skipped.join("\n  "));
console.log(
  "\nNext:\n" +
    "  1. Set SUPABASE_PROJECT_REF (dev/staging project ID) in your shell/user env.\n" +
    "  2. Start `claude` in the repo, approve the project MCP servers, run /mcp -> supabase -> Authenticate.\n" +
    "  3. Commit .claude/, .mcp.json and .github/; then you can delete setup/claude-code/.\n" +
    "  Guide: docs/AI_WORKFLOW.md",
);
