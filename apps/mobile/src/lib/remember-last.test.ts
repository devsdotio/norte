import { describe, expect, it, vi } from "vitest";

import { rememberLast, type KeyValueStore } from "./encrypted-storage";

vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));
vi.mock("expo-secure-store", () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0 }));

function slowStore() {
  const map = new Map<string, string>();
  const reads = { count: 0 };
  const tick = () => new Promise((r) => setTimeout(r, 1));
  const store: KeyValueStore = {
    getItem: async (k) => {
      reads.count++;
      const v = map.get(k) ?? null;
      await tick();
      return v;
    },
    setItem: async (k, v) => {
      await tick();
      map.set(k, v);
    },
    removeItem: async (k) => {
      await tick();
      map.delete(k);
    },
  };
  return { map, reads, store };
}

describe("rememberLast", () => {
  it("reads the store once, then answers from memory", async () => {
    const { map, reads, store } = slowStore();
    map.set("s", "one");
    const mem = rememberLast(store);
    expect([await mem.getItem("s"), await mem.getItem("s")]).toEqual(["one", "one"]);
    expect(reads.count).toBe(1);
  });

  it("gives the new value after a refresh and nothing after a sign-out", async () => {
    const mem = rememberLast(slowStore().store);
    await mem.setItem("s", "two");
    expect(await mem.getItem("s")).toBe("two");
    await mem.removeItem("s");
    expect(await mem.getItem("s")).toBeNull();
  });

  it("never brings a session back when a sign-out overlaps a read or a save", async () => {
    const { map, store } = slowStore();
    map.set("s", "old");
    const mem = rememberLast(store);
    await Promise.all([mem.getItem("s"), mem.removeItem("s")]);
    expect(await mem.getItem("s")).toBeNull();
    await Promise.all([mem.setItem("s", "late"), mem.removeItem("s")]);
    expect(await mem.getItem("s")).toBeNull();
  });
});
