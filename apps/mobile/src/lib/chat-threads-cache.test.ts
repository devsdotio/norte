import { describe, expect, it } from "vitest";

import { readCachedThreads, writeCachedThreads } from "./chat-threads-cache";
import type { KeyValueStore } from "./encrypted-storage";
import type { ChatThread } from "./errand-chat";

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => void data.set(k, v),
    removeItem: async (k) => void data.delete(k),
  };
}

const thread = (id: string): ChatThread => ({
  errandId: id,
  errandKind: "pabili",
  errandStatus: "confirmed",
  description: "Rice",
  open: true,
  otherName: null,
  last: { body: "On my way", hasPhoto: false, mine: false },
  lastAt: "2026-12-20T01:00:00Z",
  unread: 1,
});

describe("chat threads cache", () => {
  it("reads back what was written, per account and side", async () => {
    const store = memoryStore();
    await writeCachedThreads(store, "u1", "customer", [thread("a")]);
    expect(await readCachedThreads(store, "u1", "customer")).toEqual([thread("a")]);
    expect(await readCachedThreads(store, "u2", "customer")).toBeNull();
    expect(await readCachedThreads(store, "u1", "rider")).toBeNull();
  });

  it("ignores a broken or foreign value instead of showing it", async () => {
    const store = memoryStore();
    store.data.set("norte.chats.customer.u1", "{not json");
    expect(await readCachedThreads(store, "u1", "customer")).toBeNull();
    store.data.set("norte.chats.customer.u1", JSON.stringify([{ errandId: "a" }]));
    expect(await readCachedThreads(store, "u1", "customer")).toBeNull();
  });

  it("keeps at most 50 threads and never throws when the store fails", async () => {
    const store = memoryStore();
    await writeCachedThreads(store, "u1", "rider", Array.from({ length: 60 }, (_, i) => thread(String(i))));
    expect((await readCachedThreads(store, "u1", "rider"))?.length).toBe(50);
    const broken: KeyValueStore = {
      getItem: () => Promise.reject(new Error("x")),
      setItem: () => Promise.reject(new Error("x")),
      removeItem: () => Promise.reject(new Error("x")),
    };
    await expect(writeCachedThreads(broken, "u1", "rider", [])).resolves.toBeUndefined();
    expect(await readCachedThreads(broken, "u1", "rider")).toBeNull();
  });
});
