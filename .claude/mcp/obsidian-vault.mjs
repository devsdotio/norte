#!/usr/bin/env node
// Launches the MCPVault MCP server (free, MIT, https://github.com/bitbonsai/mcpvault) over the
// repo's docs/ folder — the same folder both devs open as their Obsidian vault.
// Plain Node so one .mcp.json entry works on Windows (npx needs a shell there) and macOS/Linux.
// Read-only on purpose: doc edits go through normal file edits + git so they show up in diffs.
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PKG = "@bitbonsai/mcpvault@0.18.9"; // pinned so both devs run the same server
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const vault = join(root, "docs");

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 12)) {
  process.stderr.write(`obsidian-vault MCP: needs Node >= 22.12 (found ${process.versions.node}).\n`);
  process.exit(1);
}

const args = ["-y", PKG, vault, "--read-only"];
const child =
  process.platform === "win32"
    ? spawn("cmd.exe", ["/d", "/s", "/c", "npx", ...args.map((a) => `"${a}"`)], {
        stdio: "inherit",
        windowsVerbatimArguments: true,
      })
    : spawn("npx", args, { stdio: "inherit" });

child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
