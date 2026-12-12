import { describe, expect, it, vi } from "vitest";

import {
  createPushRegistration,
  needsRegistration,
  pushPermission,
  registeredAfterAuthChange,
  type PushRegistrationDeps,
} from "./push-registration";

const TOKEN = "ExponentPushToken[abc123def456]";

function deps(over: Partial<PushRegistrationDeps> = {}) {
  const calls: string[] = [];
  const d: PushRegistrationDeps = {
    platform: "android",
    projectId: "proj-1",
    isDevice: true,
    isExpoGo: false,
    getPermission: async () => "granted",
    requestPermission: async () => "granted",
    setupChannels: async () => void calls.push("channels"),
    getToken: async (projectId) => {
      calls.push(`token:${projectId}`);
      return TOKEN;
    },
    register: async (token, platform) => void calls.push(`register:${token}:${platform}`),
    unregister: async (token) => void calls.push(`unregister:${token}`),
    ...over,
  };
  return { d, calls };
}

describe("push registration (F5.6)", () => {
  it("sets up channels, gets the Expo token with the project id, and registers it", async () => {
    const { d, calls } = deps();
    const reg = createPushRegistration(d);
    expect(await reg.register({ ask: true })).toBe("registered");
    expect(calls).toEqual(["channels", "token:proj-1", `register:${TOKEN}:android`]);
    expect(reg.token()).toBe(TOKEN);
  });

  it("does nothing without an EAS project, in Expo Go, on a simulator or on web", async () => {
    for (const over of [{ projectId: null }, { isExpoGo: true }, { isDevice: false }, { platform: "web" }]) {
      const { d, calls } = deps(over);
      const reg = createPushRegistration(d);
      expect(reg.supported()).toBe(false);
      expect(await reg.register({ ask: true })).toBe("unsupported");
      expect(calls).toEqual([]);
    }
  });

  it("asks for permission only when told to, and stops if it is refused", async () => {
    const request = vi.fn(async () => "denied" as const);
    const { d, calls } = deps({ getPermission: async () => "undetermined", requestPermission: request });
    const reg = createPushRegistration(d);
    expect(await reg.register({ ask: false })).toBe("denied");
    expect(request).not.toHaveBeenCalled();
    expect(await reg.register({ ask: true })).toBe("denied");
    expect(request).toHaveBeenCalledOnce();
    expect(calls).toEqual(["channels", "channels"]);
  });

  it("reports a failure instead of throwing when the token or the server call fails", async () => {
    const noToken = createPushRegistration(deps({ getToken: async () => Promise.reject(new Error("offline")) }).d);
    expect(await noToken.register({ ask: true })).toBe("failed");
    expect(noToken.token()).toBeNull();

    const noServer = createPushRegistration(deps({ register: async () => Promise.reject(new Error("500")) }).d);
    expect(await noServer.register({ ask: true })).toBe("failed");
    expect(noServer.token()).toBeNull();
  });

  it("a phone that was never asked counts as undetermined, so the prompt is shown", () => {
    // Android 13+: expo-notifications says "denied" on a fresh install, with canAskAgain still true.
    expect(pushPermission({ status: "denied", canAskAgain: true })).toBe("undetermined");
    expect(pushPermission({ status: "denied", canAskAgain: false })).toBe("denied");
    expect(pushPermission({ status: "undetermined", canAskAgain: true })).toBe("undetermined");
    expect(pushPermission({ status: "granted", canAskAgain: true })).toBe("granted");
  });

  it("says which step stopped a registration, and nothing when it works", async () => {
    const run = async (over: Partial<PushRegistrationDeps>) => {
      const onProblem = vi.fn();
      await createPushRegistration(deps({ ...over, onProblem }).d).register({ ask: true });
      return onProblem.mock.calls;
    };
    const noFcm = new Error("no FCM");
    const down = new Error("500");
    expect(await run({ getPermission: async () => "denied" })).toEqual([["permission"]]);
    expect(await run({ getToken: async () => Promise.reject(noFcm) })).toEqual([["token", noFcm]]);
    expect(await run({ register: async () => Promise.reject(down) })).toEqual([["server", down]]);
    expect(await run({})).toEqual([]);
  });

  it("unregisters the token it registered, once, and never throws", async () => {
    const { d, calls } = deps();
    const reg = createPushRegistration(d);
    await reg.unregister();
    expect(calls).toEqual([]);
    await reg.register({ ask: true });
    await reg.unregister();
    await reg.unregister();
    expect(calls.filter((c) => c.startsWith("unregister"))).toEqual([`unregister:${TOKEN}`]);
    expect(reg.token()).toBeNull();

    const failing = createPushRegistration(deps({ unregister: async () => Promise.reject(new Error("offline")) }).d);
    await failing.register({ ask: true });
    await expect(failing.unregister()).resolves.toBeUndefined();
  });

  it("gives up on a slow unregister so sign-out never hangs", async () => {
    vi.useFakeTimers();
    try {
      const reg = createPushRegistration(deps({ unregister: () => new Promise(() => {}) }).d);
      await reg.register({ ask: true });
      const done = reg.unregister({ timeoutMs: 3000 });
      await vi.advanceTimersByTimeAsync(3000);
      await expect(done).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("push", () => {
  it("re-registers this phone for the new account after a sign-in", () => {
    expect(needsRegistration(null, "A")).toBe(true);
    expect(needsRegistration("A", "B")).toBe(true);
    expect(needsRegistration("A", "A")).toBe(false);
  });

  it("registers again when the same account signs out and back in", () => {
    // Signed in as A and registered.
    let registeredFor: string | null = "A";
    // Sign-out (e.g. forgot PIN): the phone no longer counts as registered for anyone.
    registeredFor = registeredAfterAuthChange(registeredFor, null);
    expect(registeredFor).toBeNull();
    // A signs in again: register again (sign-out unregistered the token).
    registeredFor = registeredAfterAuthChange(registeredFor, "A");
    expect(needsRegistration(registeredFor, "A")).toBe(true);
    // While still signed in, nothing changes.
    expect(registeredAfterAuthChange("A", "A")).toBe("A");
  });
});
