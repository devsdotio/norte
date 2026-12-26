import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// apps/mobile, from src/lib.
const root = join(__dirname, "..", "..");
const eas = JSON.parse(readFileSync(join(root, "eas.json"), "utf8")) as {
  cli: { appVersionSource: string };
  build: Record<string, { channel?: string; environment?: string; autoIncrement?: boolean; android?: { buildType?: string } }>;
};
const appConfig = readFileSync(join(root, "app.config.ts"), "utf8");

describe("release builds and over-the-air updates (ADR-057)", () => {
  it("has a production profile that builds a Play Store bundle with its own version codes", () => {
    const prod = eas.build.production;
    if (!prod) throw new Error("no production profile in eas.json");
    expect(prod.environment).toBe("production");
    expect(prod.autoIncrement).toBe(true);
    expect(prod.android?.buildType).toBe("app-bundle");
    expect(eas.cli.appVersionSource).toBe("remote");
  });

  it("gives every build profile the update channel of the same name", () => {
    for (const [name, profile] of Object.entries(eas.build)) {
      if (name === "base") continue;
      expect(profile.channel, name).toBe(name);
    }
  });

  it("points updates at this EAS project and matches them to builds by app version", () => {
    expect(appConfig).toMatch(/updates:\s*\{\s*url:\s*`https:\/\/u\.expo\.dev\/\$\{easProjectId\}`\s*\}/);
    expect(appConfig).toMatch(/runtimeVersion:\s*\{\s*policy:\s*"appVersion"\s*\}/);
  });
});
