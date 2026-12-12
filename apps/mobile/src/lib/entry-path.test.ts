import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { PUSH_KINDS, pushRoute } from "@norte/shared";
import { describe, expect, it, vi } from "vitest";

import { ENTRY_PATH, RIDER_STEP_HREFS } from "./entry-route";
import { RIDER_TABS } from "./rider-nav";

// rider-nav only needs the router to move; nothing here navigates.
vi.mock("expo-router", () => ({ router: {} }));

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

/** The screen files a route can open: an href written with its groups names its file, one without them is a URL. */
function screensFor(route: string): string[] {
  const path = route.split("?")[0]!;
  const url = `/${path.split("/").filter((p) => p && !/^\(.*\)$/.test(p) && p !== "index").join("/")}`;
  return screensByUrl().get(url) ?? [];
}

// F5.7: the rider tabs sit beside the customer tabs; two screens on one URL would open the wrong side.
describe("routes opened from outside the tabs", () => {
  const ERRAND = "11111111-1111-4111-8111-111111111111";
  it.each(PUSH_KINDS.map((kind) => [kind]))("a tapped %s push opens one screen", (kind) => {
    const routes = [ERRAND, undefined].flatMap((errandId) =>
      (["customer", "rider"] as const).map((side) => pushRoute({ kind, errandId, side }, side)),
    );
    const opened = routes.filter((route) => route !== null);
    expect(opened.length).toBeGreaterThanOrEqual(2);
    for (const route of opened) expect(screensFor(route), route).toHaveLength(1);
  });

  it.each(Object.entries(RIDER_STEP_HREFS))("the rider step %s opens one screen", (_step, href) => {
    expect(screensFor(String(href))).toHaveLength(1);
  });

  it.each(RIDER_TABS.map((tab) => [tab]))("the rider tab %s opens one screen", (tab) => {
    expect(screensFor(`/(rider)/${tab}`)).toEqual([`(rider)/(tabs)/${tab}.tsx`]);
  });
});
