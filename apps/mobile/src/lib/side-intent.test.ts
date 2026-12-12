import { KycStatus } from "@norte/shared";
import { describe, expect, it, vi } from "vitest";

import type { KeyValueStore } from "./encrypted-storage";
import { createIntentStore, intentToSave, openOrdering, sessionPlan } from "./side-intent";
import { SWITCH_MESSAGES } from "./side-switch";

// vi.mock is hoisted above the imports.
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));

const row = { kycStatus: KycStatus.Approved };
const signIn = { fresh: true, intent: "customer", standing: null, rememberedSide: null } as const;

describe("side-intent: what the choice does when a session starts", () => {
  it("after a sign-in, 'order' opens ordering and 'ride' opens riding for a rider", () => {
    expect(sessionPlan({ ...signIn, standing: row })).toBe("order");
    expect(sessionPlan({ ...signIn, standing: row, intent: "rider" })).toBe("ride");
  });

  it("after a sign-in, an account with no rider row orders, or starts registration", () => {
    expect(sessionPlan(signIn)).toBe("keep");
    expect(sessionPlan({ ...signIn, intent: "rider" })).toBe("start_rider");
  });

  it("a restart never moves a rider to the saved choice: the remembered side decides", () => {
    for (const intent of ["customer", "rider", null] as const) {
      expect(sessionPlan({ fresh: false, intent, standing: row, rememberedSide: null })).toBe("keep");
    }
  });

  it("a restart half-way through becoming a rider carries on; after switching to ordering it doesn't", () => {
    expect(sessionPlan({ ...signIn, fresh: false, intent: "rider" })).toBe("start_rider");
    expect(sessionPlan({ ...signIn, fresh: false, intent: "customer" })).toBe("keep");
  });

  it("no choice changes nothing (signed in before the welcome screen existed)", () => {
    expect(sessionPlan({ ...signIn, intent: null })).toBe("keep");
    expect(sessionPlan({ ...signIn, intent: null, standing: row })).toBe("keep");
  });

  it("waits while anything it needs is loading", () => {
    expect(sessionPlan({ ...signIn, standing: "loading" })).toBe("wait");
    expect(sessionPlan({ ...signIn, intent: "loading" })).toBe("wait");
    expect(sessionPlan({ ...signIn, rememberedSide: "loading" })).toBe("wait");
  });

  it("an unreadable standing: waits for the retry, or keeps the side this account last used", () => {
    expect(sessionPlan({ ...signIn, standing: "unknown", intent: "rider" })).toBe("wait");
    expect(sessionPlan({ ...signIn, standing: "unknown", rememberedSide: "rider" })).toBe("keep");
  });
});

describe("side-intent: a rider who chose 'order'", () => {
  const deps = (over: Partial<Parameters<typeof openOrdering>[0]> = {}) => ({
    fetchOwnRiderPresence: vi.fn(async () => null),
    fetchActiveErrands: vi.fn(async () => ({ errands: [] as unknown[] })),
    setRiderOnline: vi.fn(async () => ({})),
    tell: vi.fn(),
    ...over,
  });
  const online = async () => ({ online: true, zoneId: "z1" }) as never;

  it("opens ordering", async () => {
    const d = deps();
    expect(await openOrdering(d)).toBe("customer");
    expect(d.setRiderOnline).not.toHaveBeenCalled();
    expect(d.tell).not.toHaveBeenCalled();
  });

  it("goes offline first when online, without asking", async () => {
    const d = deps({ fetchOwnRiderPresence: online });
    expect(await openOrdering(d)).toBe("customer");
    expect(d.setRiderOnline).toHaveBeenCalledWith({ online: false, zoneId: "z1" });
  });

  it("opens riding and says why with an active job, an unreadable state, or when going offline fails", async () => {
    const job = deps({ fetchActiveErrands: async () => ({ errands: [{}] }) });
    expect(await openOrdering(job)).toBe("rider");
    expect(job.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.activeJob);

    const down = deps({ fetchActiveErrands: async () => ({ error: "offline" }) });
    expect(await openOrdering(down)).toBe("rider");
    expect(down.tell).toHaveBeenCalledWith(SWITCH_MESSAGES.checkFailed);

    const stuck = deps({ fetchOwnRiderPresence: online, setRiderOnline: async () => ({ error: "500" }) });
    expect(await openOrdering(stuck)).toBe("rider");
  });
});

describe("side-intent: the saved choice", () => {
  it("follows the side while signed in, so it is never stale at the next sign-in", () => {
    expect(intentToSave({ side: "rider", settled: true, intent: "customer" })).toBe("rider");
    expect(intentToSave({ side: "customer", settled: true, intent: "rider" })).toBe("customer");
    expect(intentToSave({ side: "customer", settled: true, intent: null })).toBe("customer");
    expect(intentToSave({ side: "rider", settled: true, intent: "rider" })).toBeNull();
  });

  it("is not overwritten before it was used, or while signed out", () => {
    expect(intentToSave({ side: "customer", settled: false, intent: "rider" })).toBeNull();
    expect(intentToSave({ side: null, settled: true, intent: "rider" })).toBeNull();
  });

  it("is kept on the phone; a bad value or a storage error reads as no choice", async () => {
    const map = new Map<string, string>();
    const store: KeyValueStore = {
      getItem: async (k) => map.get(k) ?? null,
      setItem: async (k, v) => void map.set(k, v),
      removeItem: async (k) => void map.delete(k),
    };
    const intent = createIntentStore(store);
    expect(await intent.get()).toBeNull();
    await intent.set("rider");
    expect(await intent.get()).toBe("rider");
    map.set("norte.intent", "admin");
    expect(await intent.get()).toBeNull();

    const fail = async () => {
      throw new Error("disk");
    };
    const broken = createIntentStore({ getItem: fail, setItem: fail, removeItem: fail });
    expect(await broken.get()).toBeNull();
    await expect(broken.set("rider")).resolves.toBeUndefined();
  });
});
