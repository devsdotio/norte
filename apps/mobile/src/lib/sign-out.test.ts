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

describe("sign-out without signal", () => {
  const offline = new Error("offline");
  const isNetworkError = (error: unknown) => error === offline;

  function recorder(answer: (scope: string) => { error?: unknown }) {
    const scopes: string[] = [];
    return {
      scopes,
      deps: {
        isOnlineRider: async () => false,
        goOffline: async () => ({}),
        unregisterPush: async () => {},
        signOut: async (scope: "global" | "local") => {
          scopes.push(scope);
          return answer(scope);
        },
        isNetworkError,
      },
    };
  }

  it("falls back to signing this phone out when the global sign-out can't reach the server", async () => {
    const r = recorder((scope) => (scope === "global" ? { error: offline } : {}));
    await expect(signOutSteps(r.deps)).resolves.toEqual({});
    expect(r.scopes).toEqual(["global", "local"]);
  });

  it("counts a local sign-out as done when only its server request failed", async () => {
    const r = recorder(() => ({ error: offline }));
    await expect(signOutSteps(r.deps)).resolves.toEqual({});
    expect(r.scopes).toEqual(["global", "local"]);
    const local = recorder(() => ({ error: offline }));
    await expect(signOutSteps(local.deps, { scope: "local" })).resolves.toEqual({});
    expect(local.scopes).toEqual(["local"]);
  });

  it("keeps a refusal from the server as an error, with no fallback", async () => {
    const refused = { status: 500 };
    const r = recorder(() => ({ error: refused }));
    await expect(signOutSteps(r.deps)).resolves.toEqual({ error: refused });
    expect(r.scopes).toEqual(["global"]);
  });

  it("signs out of every device when there is signal", async () => {
    const r = recorder(() => ({}));
    await expect(signOutSteps(r.deps)).resolves.toEqual({});
    expect(r.scopes).toEqual(["global"]);
  });
});
