import { describe, expect, it, vi } from "vitest";

// F2.7 — the phone's copy of the store directory: read back only when it is this shape and under a week old.
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));

const { STORE_CACHE_MAX_AGE_MS, parseStoreCache } = await import("./store-cache");

const NOW = new Date("2026-12-28T10:00:00Z");
const STORE = { id: "s-1", name: "Bogo Fresh Mart", category: "grocery", location: { lat: 11.05, lng: 124 }, note: null, hours: null, status: "listed" };
const raw = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ savedAt: "2026-12-27T10:00:00Z", stores: [STORE], usualIds: ["s-1"], popularIds: ["s-1"], ...over });

describe("parseStoreCache", () => {
  it("reads back a saved copy", () => {
    expect(parseStoreCache(raw(), NOW)).toEqual({
      savedAt: "2026-12-27T10:00:00Z",
      stores: [STORE],
      usualIds: ["s-1"],
      popularIds: ["s-1"],
    });
  });

  it("ignores nothing saved, broken JSON or a copy without stores", () => {
    expect(parseStoreCache(null, NOW)).toBeNull();
    expect(parseStoreCache("{not json", NOW)).toBeNull();
    expect(parseStoreCache(JSON.stringify({ savedAt: "2026-12-27T10:00:00Z" }), NOW)).toBeNull();
  });

  it("ignores a copy older than a week, or dated in the future", () => {
    const old = new Date(NOW.getTime() - STORE_CACHE_MAX_AGE_MS - 1000).toISOString();
    expect(parseStoreCache(raw({ savedAt: old }), NOW)).toBeNull();
    expect(parseStoreCache(raw({ savedAt: "2027-01-05T10:00:00Z" }), NOW)).toBeNull();
    const almost = new Date(NOW.getTime() - STORE_CACHE_MAX_AGE_MS + 60_000).toISOString();
    expect(parseStoreCache(raw({ savedAt: almost }), NOW)).not.toBeNull();
  });

  it("drops stores it can't use and ids that aren't strings", () => {
    const cache = parseStoreCache(
      raw({
        stores: [STORE, { ...STORE, id: "s-2", category: "bakery" }, { ...STORE, id: "s-3", status: "hidden" }, { id: "x" }],
        usualIds: ["s-1", 7, null],
      }),
      NOW,
    );
    expect(cache?.stores.map((s) => s.id)).toEqual(["s-1"]);
    expect(cache?.usualIds).toEqual(["s-1"]);
  });
});
