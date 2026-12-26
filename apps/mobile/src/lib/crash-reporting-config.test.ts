import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// apps/mobile, from src/lib.
const root = join(__dirname, "..", "..");
const read = (f: string) => readFileSync(join(root, f), "utf8");

describe("crash reporting wiring (ADR-058)", () => {
  it("starts Sentry before anything else in the app entry, the background task included", () => {
    const imports = [...read("index.js").matchAll(/^import "([^"]+)";/gm)].map((m) => m[1]);
    expect(imports[0]).toBe("./src/lib/crash-reporting");
    expect(imports.indexOf("./src/lib/crash-reporting")).toBeLessThan(imports.indexOf("./src/lib/rider-background-location"));
  });

  it("sends no personal data, screenshots or view dumps, and scrubs every report", () => {
    const src = read("src/lib/crash-reporting.ts");
    expect(src).toMatch(/sendDefaultPii:\s*false/);
    expect(src).toMatch(/attachScreenshot:\s*false/);
    expect(src).toMatch(/attachViewHierarchy:\s*false/);
    expect(src).toMatch(/enabled:\s*!PROTOTYPE_MODE/);
    expect(src).toMatch(/beforeSend:\s*\(event\)\s*=>\s*scrubEvent\(event\)/);
    expect(src).toMatch(/beforeSendTransaction:\s*\(event\)\s*=>\s*scrubEvent\(event\)/);
    expect(src).toMatch(/beforeBreadcrumb:\s*\(crumb\)\s*=>\s*scrubBreadcrumb\(crumb\)/);
    expect(src).not.toMatch(/mobileReplayIntegration|feedbackIntegration|profilesSampleRate/);
  });

  it("never commits a Sentry auth token", () => {
    for (const f of ["app.config.ts", "eas.json", "src/lib/crash-reporting.ts"]) {
      expect(read(f), f).not.toMatch(/sntrys_|sntryu_/);
    }
  });
});
