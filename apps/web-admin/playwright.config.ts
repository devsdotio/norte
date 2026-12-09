// Nightly browser checks for web-admin against a fresh local Supabase stack seeded by
// scripts/e2e/seed-devices.mjs (.github/workflows/nightly-e2e.yml). See docs/TESTING.md.
//   node scripts/e2e/seed-devices.mjs && pnpm --filter @norte/web-admin e2e
import { execSync } from "node:child_process";
import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

import { ADMIN_STATE } from "./e2e/helpers";

const ROOT = path.resolve(__dirname, "../..");
const CLI = process.env.SUPABASE_CLI ?? "npx supabase";

/** API URL and keys of the local stack (`supabase status -o env`). Empty when no stack is running. */
function localStack(): Record<string, string> {
  try {
    const out = execSync(`${CLI} status -o env --workdir "${ROOT}"`, { stdio: ["ignore", "pipe", "ignore"] }).toString();
    return Object.fromEntries(
      out
        .split("\n")
        .map((line) => line.match(/^(\w+)="?(.*?)"?\r?$/))
        .filter((m): m is RegExpMatchArray => m !== null)
        .map((m) => [m[1], m[2]]),
    );
  } catch {
    return {};
  }
}

const local = localStack();
if (process.env.CI && !local.API_URL) {
  throw new Error("No local Supabase stack (`supabase status` failed). Start it and seed it before the e2e run.");
}
if (local.API_URL && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(local.API_URL)) {
  throw new Error("web-admin e2e runs against a local Supabase stack only.");
}

export default defineConfig({
  testDir: "./e2e",
  // The specs share one seeded stack and change it (suspend, resolve, settings): one worker, in order.
  fullyParallel: false,
  workers: 1,
  retries: 1,
  forbidOnly: !!process.env.CI,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:3001",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    // Signs in once and warms the pages up. No trace or screenshot: it types the admin password.
    { name: "setup", testMatch: /\.setup\.ts$/, use: { trace: "off", screenshot: "off", video: "off" } },
    {
      name: "chromium",
      testMatch: /\.spec\.ts$/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], storageState: ADMIN_STATE },
    },
  ],
  webServer: {
    command: "pnpm --filter @norte/web-admin dev",
    url: "http://localhost:3001/login",
    cwd: ROOT,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    env: {
      ...(process.env as Record<string, string>),
      NEXT_PUBLIC_SUPABASE_URL: local.API_URL ?? "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: local.ANON_KEY ?? "",
      SUPABASE_SERVICE_ROLE_KEY: local.SERVICE_ROLE_KEY ?? "",
    },
  },
});
