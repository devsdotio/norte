/**
 * Registers this phone for push (F5.6 part 2, ADR-032). Expo calls are passed in (`push.ts` wires the real
 * ones), so the rules here are tested without a device.
 *
 * Push needs an EAS project id (none = push stays off), a real device and a development or store build:
 * Expo Go cannot receive remote push.
 */

export type PushPermission = "granted" | "denied" | "undetermined";
export type PushRegisterResult = "registered" | "unsupported" | "denied" | "failed";

export type PushRegistrationDeps = {
  platform: string;
  projectId: string | null;
  isDevice: boolean;
  isExpoGo: boolean;
  getPermission: () => Promise<PushPermission>;
  requestPermission: () => Promise<PushPermission>;
  /** Android notification channels; must exist before the token is requested on Android 13+. */
  setupChannels: () => Promise<void>;
  getToken: (projectId: string) => Promise<string>;
  /** `register_push_token` RPC; throws on failure. */
  register: (token: string, platform: "android" | "ios") => Promise<void>;
  /** `unregister_push_token` RPC; throws on failure. */
  unregister: (token: string) => Promise<void>;
  /** Told why a registration didn't happen (development log); never shown to the person. */
  onProblem?: (step: "permission" | "token" | "server", error?: unknown) => void;
};

export type PushRegistration = {
  supported: () => boolean;
  /** `ask`: show the system prompt if it can still be shown. */
  register: (opts: { ask: boolean }) => Promise<PushRegisterResult>;
  /** Best effort, before sign-out: the next person on this phone must not get this account's pushes. */
  unregister: (opts?: { timeoutMs?: number }) => Promise<void>;
  token: () => string | null;
};

/**
 * Expo's answer as ours. On Android 13+ expo-notifications reports a fresh install as "denied" (notifications are off
 * until allowed), so "denied" only counts while Android won't show the prompt again. Someone who refuses once can be
 * asked one more time; after a second refusal Android stops it.
 */
export function pushPermission(p: { status: string; canAskAgain: boolean }): PushPermission {
  if (p.status === "granted") return "granted";
  return p.status === "denied" && !p.canAskAgain ? "denied" : "undetermined";
}

export function createPushRegistration(deps: PushRegistrationDeps): PushRegistration {
  let current: string | null = null;

  const supported = () =>
    !!deps.projectId && deps.isDevice && !deps.isExpoGo && (deps.platform === "android" || deps.platform === "ios");

  return {
    supported,
    token: () => current,

    async register({ ask }) {
      if (!supported()) return "unsupported";
      let step: "permission" | "token" | "server" = "permission";
      try {
        await deps.setupChannels();
        let permission = await deps.getPermission();
        if (permission !== "granted" && ask && permission === "undetermined") {
          permission = await deps.requestPermission();
        }
        if (permission !== "granted") {
          deps.onProblem?.("permission");
          return "denied";
        }

        step = "token";
        const token = await deps.getToken(deps.projectId as string);
        step = "server";
        await deps.register(token, deps.platform as "android" | "ios");
        current = token;
        return "registered";
      } catch (error) {
        deps.onProblem?.(step, error);
        return "failed";
      }
    },

    async unregister({ timeoutMs = 3000 } = {}) {
      const token = current;
      if (!token) return;
      current = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          deps.unregister(token),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, timeoutMs);
          }),
        ]);
      } catch {
        // Offline: the server drops the token when Expo reports it unregistered, or the next sign-in moves it.
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}

/** True when this phone still has to be registered for `userId` (nobody yet, or a different account signed in). */
export function needsRegistration(registeredFor: string | null, userId: string): boolean {
  return registeredFor !== userId;
}

/** Who this phone counts as registered for after the signed-in account changes: nobody once signed out. */
export function registeredAfterAuthChange(registeredFor: string | null, userId: string | null): string | null {
  return userId === null ? null : registeredFor;
}
