import { describe, expect, it, vi } from "vitest";

import { signOutSteps } from "./sign-out";

function setup(over: Partial<Parameters<typeof signOutSteps>[0]> = {}) {
  const calls: string[] = [];
  const deps = {
    isOnlineRider: async () => true,
    goOffline: async () => {
      calls.push("goOffline");
      return {} as { error?: string };
    },
    unregisterPush: async () => void calls.push("unregisterPush"),
    signOut: async () => {
      calls.push("signOut");
      return {} as { error?: unknown };
    },
    ...over,
  };
  return { deps, calls };
}

describe("auth", () => {
  it("signing out takes an online rider offline first", async () => {
    const { deps, calls } = setup();
    await signOutSteps(deps);
    expect(calls).toEqual(["goOffline", "unregisterPush", "signOut"]);
  });

  it("a failed go-offline still signs out", async () => {
    const a = setup({ goOffline: async () => ({ error: "nope" }) });
    await signOutSteps(a.deps);
    expect(a.calls).toEqual(["unregisterPush", "signOut"]);
    const b = setup({
      goOffline: async () => {
        throw new Error("net");
      },
    });
    await signOutSteps(b.deps);
    expect(b.calls).toEqual(["unregisterPush", "signOut"]);
  });

  it("does not call go-offline for an account that is not an online rider", async () => {
    const { deps, calls } = setup({ isOnlineRider: async () => false });
    await signOutSteps(deps);
    expect(calls).toEqual(["unregisterPush", "signOut"]);
  });

  it("tries go-offline once when the presence read fails", async () => {
    const { deps, calls } = setup({
      isOnlineRider: async () => {
        throw new Error("net");
      },
    });
    await signOutSteps(deps);
    expect(calls).toEqual(["goOffline", "unregisterPush", "signOut"]);
  });

  it("gives up on a hanging go-offline and returns the sign-out result", async () => {
    vi.useFakeTimers();
    try {
      const { deps, calls } = setup({
        goOffline: () => new Promise(() => {}),
        signOut: async () => ({ error: "x" }),
      });
      const done = signOutSteps(deps, { timeoutMs: 4000 });
      await vi.advanceTimersByTimeAsync(4000);
      await expect(done).resolves.toEqual({ error: "x" });
      expect(calls).toEqual(["unregisterPush"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tries go-offline even when no zone is known (the presence read failed)", async () => {
    let zone: string | null = "unset";
    const { deps, calls } = setup({
      isOnlineRider: async () => {
        throw new Error("net");
      },
      goOffline: async () => {
        zone = null;
        calls.push("goOffline");
        return {};
      },
    });
    await signOutSteps(deps);
    expect(calls).toEqual(["goOffline", "unregisterPush", "signOut"]);
    expect(zone).toBeNull();
  });

  it("a stalled presence read is bounded: go-offline is tried once, then sign-out continues", async () => {
    vi.useFakeTimers();
    try {
      const { deps, calls } = setup({ isOnlineRider: () => new Promise(() => {}) });
      const done = signOutSteps(deps, { timeoutMs: 4000 });
      await vi.advanceTimersByTimeAsync(4000);
      await expect(done).resolves.toEqual({});
      expect(calls).toEqual(["goOffline", "unregisterPush", "signOut"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
