import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

// The admin is rendered on a UTC server: a date formatted without a time zone shows Bogo times 8 h early
// (audit 2026-12-21). Every date/time format in src/ must name one.
const SRC = join(__dirname, "..");
const CALL = /\.toLocale(?:Date|Time)?String\(\s*"en-PH",\s*\{([^}]*)\}/g;
const DATE_PART = /\b(dateStyle|timeStyle|year|month|day|weekday|hour|minute)\b/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("admin date formatting", () => {
  it("names a time zone wherever it formats a date or time", () => {
    const missing: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(CALL)) {
        const options = match[1] ?? "";
        if (DATE_PART.test(options) && !/\btimeZone\b/.test(options)) {
          const line = text.slice(0, match.index).split("\n").length;
          missing.push(`${relative(SRC, file)}:${line}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
