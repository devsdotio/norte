import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

import { ENTRY_PATH } from "./entry-route";

const APP_DIR = join(__dirname, "../../app");

/** The URL expo-router gives each screen file: groups such as "(customer)" and a trailing "index" drop out. */
function screensByUrl(): Map<string, string[]> {
  const urls = new Map<string, string[]>();
  for (const entry of readdirSync(APP_DIR, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".tsx") || entry.name === "_layout.tsx") continue;
    const file = relative(APP_DIR, join(entry.parentPath, entry.name)).split(sep).join("/");
    const parts = file.replace(/\.tsx$/, "").split("/").filter((p) => !/^\(.*\)$/.test(p) && p !== "index");
    const url = `/${parts.join("/")}`;
    urls.set(url, [...(urls.get(url) ?? []), file]);
  }
  return urls;
}

describe("ENTRY_PATH", () => {
  // "/" is both app/index.tsx and the customer Home tab, and expo-router picks the one in the caller's own group:
  // from customer Account, replace("/") stayed on customer Home instead of reaching the entry.
  it("belongs to exactly one screen, so it reaches the entry from either side", () => {
    expect(screensByUrl().get(ENTRY_PATH)).toEqual(["entry.tsx"]);
  });
});
