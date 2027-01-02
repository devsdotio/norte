import { shouldAskForUnlock } from "@norte/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, Platform } from "react-native";

import { PROTOTYPE_MODE } from "@/prototype/mode";

import { appLockStore, type PinCheck } from "./app-lock-store";
import { signedInWithCode, useAuth } from "./auth-context";
import { authenticateBiometric } from "./biometrics";

/**
 * App lock (F1.12, ADR-042): PIN or fingerprint/face instead of a new SMS code on a phone that is
 * already signed in. UI only — everything under the lock keeps running (location, live updates).
 * Off on web and in prototype mode.
 */
export const appLockSupported = Platform.OS !== "web" && !PROTOTYPE_MODE;

export type AppLockStatus = "unknown" | "off" | "locked" | "unlocked";

type AppLockValue = {
  status: AppLockStatus;
  hasLock: boolean;
  biometrics: boolean;
  unlockWithPin(pin: string): Promise<PinCheck>;
  unlockWithBiometrics(): Promise<boolean>;
  setupPin(pin: string): Promise<void>;
  changePin(current: string, next: string): Promise<PinCheck>;
  removeLock(pin: string): Promise<PinCheck>;
  setBiometricsEnabled(on: boolean): Promise<void>;
  forgotPin(): Promise<void>;
  refresh(): Promise<void>;
};

/** Status for components that may render outside the provider (kit modals); "off" there. */
export function useAppLockStatus(): AppLockStatus {
  return useContext(AppLockContext)?.status ?? "off";
}

/** Why the last sign-out happened, for the phone screen to explain once. */
let signOutReason: "pin" | null = null;
export function consumeSignOutReason(): "pin" | null {
  const reason = signOutReason;
  signOutReason = null;
  return reason;
}

const AppLockContext = createContext<AppLockValue | null>(null);

export function AppLockProvider({ children }: { children: ReactNode }) {
  const { session, loading, signOut } = useAuth();
  const userId = appLockSupported ? (session?.user.id ?? null) : null;

  // This user's lock as last read; anything for another user (or none yet) counts as not read.
  const [lock, setLock] = useState<{
    userId: string;
    hasLock: boolean;
    biometrics: boolean;
    status: "locked" | "unlocked";
  } | null>(null);
  const backgroundedAt = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const rec = await appLockStore.getLock(userId).catch(() => null);
    setLock((prev) => ({
      userId,
      hasLock: !!rec,
      biometrics: !!rec?.biometrics,
      status: prev?.userId === userId ? prev.status : "unlocked",
    }));
  }, [userId]);

  // Read this user's lock when the session changes.
  useEffect(() => {
    if (!appLockSupported || loading) return;
    if (!userId) return;
    let cancelled = false;
    if (signedInWithCode()) {
      // Signed in during this run, so just proven by SMS: open, and the PIN set before on this phone still counts.
      void appLockStore.afterCodeSignIn(userId).then(
        (rec) => {
          if (!cancelled)
            setLock({
              userId,
              hasLock: !!rec,
              biometrics: !!rec?.biometrics,
              status: "unlocked",
            });
        },
        () => {
          // Couldn't read the lock (not "no lock"): don't ask for a new PIN over one that may be there.
          if (!cancelled)
            setLock({
              userId,
              hasLock: true,
              biometrics: false,
              status: "unlocked",
            });
        },
      );
    } else {
      void appLockStore.getLock(userId).then(
        (rec) => {
          if (cancelled) return;
          const ask = shouldAskForUnlock({
            hasLock: !!rec,
            coldStart: true,
            backgroundedAtMs: null,
            nowMs: Date.now(),
          });
          setLock({
            userId,
            hasLock: !!rec,
            biometrics: !!rec?.biometrics,
            status: ask ? "locked" : "unlocked",
          });
        },
        () => {
          // Couldn't read the lock (not "no lock"): stay locked; "Forgot PIN?" is the way out.
          if (!cancelled)
            setLock({
              userId,
              hasLock: true,
              biometrics: false,
              status: "locked",
            });
        },
      );
    }
    return () => {
      cancelled = true;
    };
  }, [userId, loading]);

  // Keep the last read lock at hand, so coming back can lock in the same moment (no flash of the app).
  const lockRef = useRef(lock);
  useEffect(() => {
    lockRef.current = lock;
  }, [lock]);

  // Lock again after time away.
  useEffect(() => {
    if (!userId) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background" || state === "inactive") {
        if (backgroundedAt.current == null) backgroundedAt.current = Date.now();
        return;
      }
      const away = backgroundedAt.current;
      backgroundedAt.current = null;
      const known = lockRef.current;
      if (!known || known.userId !== userId || known.status !== "unlocked")
        return;
      if (
        shouldAskForUnlock({
          hasLock: known.hasLock,
          coldStart: false,
          backgroundedAtMs: away,
          nowMs: Date.now(),
        })
      ) {
        setLock({ ...known, status: "locked" });
      }
    });
    return () => sub.remove();
  }, [userId]);

  const signOutForPin = useCallback(async () => {
    signOutReason = "pin";
    await signOut({ scope: "local", forgetLock: true });
  }, [signOut]);

  const checked = useCallback(
    async (pin: string): Promise<PinCheck> => {
      if (!userId) return { ok: false, attemptsLeft: 0, signOut: true };
      const result = await appLockStore.checkPin(userId, pin);
      if (!result.ok && result.signOut) await signOutForPin();
      return result;
    },
    [userId, signOutForPin],
  );

  const markUnlocked = useCallback(() => {
    setLock((prev) => (prev ? { ...prev, status: "unlocked" } : prev));
  }, []);

  const unlockWithPin = useCallback(
    async (pin: string) => {
      const result = await checked(pin);
      if (result.ok) markUnlocked();
      return result;
    },
    [checked, markUnlocked],
  );

  const unlockWithBiometrics = useCallback(async () => {
    if (!userId) return false;
    const ok = await authenticateBiometric("Unlock Norte");
    if (ok) {
      await appLockStore.resetFailures(userId);
      markUnlocked();
    }
    return ok;
  }, [userId, markUnlocked]);

  const setupPin = useCallback(
    async (pin: string) => {
      if (!userId) return;
      await appLockStore.setPin(userId, pin);
      await refresh();
    },
    [userId, refresh],
  );

  const changePin = useCallback(
    async (current: string, next: string) => {
      const result = await checked(current);
      if (result.ok && userId) {
        await appLockStore.setPin(userId, next);
        await refresh();
      }
      return result;
    },
    [checked, userId, refresh],
  );

  const removeLock = useCallback(
    async (pin: string) => {
      const result = await checked(pin);
      if (result.ok && userId) {
        await appLockStore.clearLock(userId);
        await appLockStore.markOffered(userId);
        await refresh();
      }
      return result;
    },
    [checked, userId, refresh],
  );

  const setBiometricsEnabled = useCallback(
    async (on: boolean) => {
      if (!userId) return;
      await appLockStore.setBiometrics(userId, on);
      await refresh();
    },
    [userId, refresh],
  );

  const forgotPin = useCallback(async () => {
    await signOut({ scope: "local", forgetLock: true });
  }, [signOut]);

  const current = lock && lock.userId === userId ? lock : null;
  const status: AppLockStatus = !appLockSupported
    ? "off"
    : loading
      ? "unknown"
      : !userId
        ? "off"
        : (current?.status ?? "unknown");

  const value = useMemo<AppLockValue>(
    () => ({
      status,
      hasLock: current?.hasLock ?? false,
      biometrics: current?.biometrics ?? false,
      unlockWithPin,
      unlockWithBiometrics,
      setupPin,
      changePin,
      removeLock,
      setBiometricsEnabled,
      forgotPin,
      refresh,
    }),
    [
      status,
      current,
      unlockWithPin,
      unlockWithBiometrics,
      setupPin,
      changePin,
      removeLock,
      setBiometricsEnabled,
      forgotPin,
      refresh,
    ],
  );

  return (
    <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>
  );
}

export function useAppLock(): AppLockValue {
  const ctx = useContext(AppLockContext);
  if (!ctx) throw new Error("useAppLock must be used within AppLockProvider");
  return ctx;
}

/**
 * After a customer's sign-up steps: offer "Protect your account" once (F1.12). Only the sign-up path
 * asks, so customers who signed up before the lock shipped aren't stopped on their next open.
 */
export async function nextAfterSignUp(
  userId: string | undefined,
): Promise<"/(auth)/protect" | "/(customer)/(tabs)"> {
  if (!appLockSupported || !userId) return "/(customer)/(tabs)";
  try {
    const [lock, offered] = await Promise.all([
      appLockStore.getLock(userId),
      appLockStore.hasOffered(userId),
    ]);
    return !lock && !offered ? "/(auth)/protect" : "/(customer)/(tabs)";
  } catch {
    return "/(customer)/(tabs)";
  }
}

/** The customer answered the offer (Set a PIN or Skip); it isn't shown again on this phone. */
export async function markAppLockOffered(userId: string): Promise<void> {
  await appLockStore.markOffered(userId).catch(() => undefined);
}
