import { describe, expect, it, vi } from "vitest";

import type { KeyValueStore } from "./encrypted-storage";

vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));
vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

const { createSupportContactSource } = await import("./support-contact");

function memory(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => void map.set(k, v),
    removeItem: async (k) => void map.delete(k),
  };
}

const CONTACT = { phone: "09171234567", facebookUrl: "https://m.me/norteph" };

describe("support contact source", () => {
  it("reads the server's values and keeps them on the phone", async () => {
    const store = memory();
    const source = createSupportContactSource({ store, fetchRemote: async () => ({ contact: CONTACT }) });
    expect(await source.current()).toEqual(CONTACT);
    expect(JSON.parse(store.map.get("norte.supportContact")!)).toEqual(CONTACT);
  });

  it("falls back to the last values when offline", async () => {
    const store = memory();
    store.map.set("norte.supportContact", JSON.stringify(CONTACT));
    const source = createSupportContactSource({
      store,
      fetchRemote: async () => {
        throw new Error("network request failed");
      },
    });
    expect(await source.current()).toEqual(CONTACT);
  });

  it("falls back to the last values when the server returns an error", async () => {
    const store = memory();
    store.map.set("norte.supportContact", JSON.stringify(CONTACT));
    const source = createSupportContactSource({ store, fetchRemote: async () => ({ error: "boom" }) });
    expect(await source.current()).toEqual(CONTACT);
  });

  it("knows nothing on a first launch with no signal", async () => {
    const source = createSupportContactSource({ store: memory(), fetchRemote: async () => ({ error: "offline" }) });
    expect(await source.current()).toBeNull();
  });

  it("asks the server once per refresh window, however many screens ask", async () => {
    let t = 0;
    const fetchRemote = vi.fn(async () => ({ contact: CONTACT }));
    const source = createSupportContactSource({ store: memory(), fetchRemote, now: () => t });
    await Promise.all([source.current(), source.current(), source.current()]);
    t += 5 * 60 * 1000;
    await source.current();
    expect(fetchRemote).toHaveBeenCalledTimes(1);
    t += 6 * 60 * 1000;
    await source.current();
    expect(fetchRemote).toHaveBeenCalledTimes(2);
  });

  it("treats a cleared contact from the server as cleared, not as missing", async () => {
    const store = memory();
    store.map.set("norte.supportContact", JSON.stringify(CONTACT));
    const source = createSupportContactSource({ store, fetchRemote: async () => ({ contact: { phone: null, facebookUrl: null } }) });
    expect(await source.current()).toEqual({ phone: null, facebookUrl: null });
  });

  it("ignores a damaged cache", async () => {
    const store = memory();
    store.map.set("norte.supportContact", "{not json");
    const source = createSupportContactSource({ store, fetchRemote: async () => ({ error: "offline" }) });
    expect(await source.current()).toBeNull();
  });
});
