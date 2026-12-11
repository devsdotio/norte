import { describe, expect, it, vi } from "vitest";

import type { KeyValueStore } from "./encrypted-storage";
import { createSideMemory } from "./side-memory";

// vi.mock is hoisted above the imports.
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));

function memory(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => void map.set(k, v),
    removeItem: async (k) => void map.delete(k),
  };
}

describe("side-memory", () => {
  it("keeps one side per account id", async () => {
    const mem = createSideMemory(memory());
    await mem.set("A", "rider");
    await mem.set("B", "customer");
    expect(await mem.get("A")).toBe("rider");
    expect(await mem.get("B")).toBe("customer");
    expect(await mem.get("C")).toBeNull();
  });

  it("reads a corrupt value as nothing", async () => {
    const store = memory();
    store.map.set("norte.side.A", "admin");
    expect(await createSideMemory(store).get("A")).toBeNull();
  });

  it("a storage error reads as nothing and never throws on write", async () => {
    const broken: KeyValueStore = {
      getItem: async () => {
        throw new Error("disk");
      },
      setItem: async () => {
        throw new Error("disk");
      },
      removeItem: async () => undefined,
    };
    const mem = createSideMemory(broken);
    expect(await mem.get("A")).toBeNull();
    await expect(mem.set("A", "rider")).resolves.toBeUndefined();
  });
});
