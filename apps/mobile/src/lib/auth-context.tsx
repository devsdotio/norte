import { isAuthRetryableFetchError, type Session, type User } from "@supabase/supabase-js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { PROTO_USER_ID } from "@/prototype/backend";
import { PROTOTYPE_MODE, protoDelay } from "@/prototype/mode";

import { appLockStore } from "./app-lock-store";
import { clearCapture } from "./capture-recovery";
import { pushRegistration } from "./push";
import { stopRiderBackgroundLocation } from "./rider-background-location";
import { fetchOwnRiderPresence, setRiderOnline } from "./rider-presence";
import { signOutSteps } from "./sign-out";
import { clearPlaceSkipped } from "./customer-address";
import { clearRecentOrders } from "./recent-orders";
import { clearStoreCache } from "./store-cache";
import { fetchOwnCustomerProfile, type CustomerProfile } from "./customer-profile";
import { supabase, supabaseConfigured } from "./supabase";
import { friendlyOtpVerifyError, friendlyPhoneAuthError, toE164Philippines } from "./phone";

/**
 * This run's session came from an SMS code (F1.12). Any other session was restored from the phone, however late it
 * arrives (opened with no signal, the refresh succeeds minutes later), so its app lock still counts.
 */
let codeSignIn = false;
export function signedInWithCode(): boolean {
  return codeSignIn;
}

/** How long to wait before reading the saved session again when it couldn't be refreshed (no signal). */
const SESSION_RETRY_MS = 3000;

/** A local, never-sent session for prototype mode. */
function prototypeSession(e164: string): Session {
  return {
    access_token: "prototype",
    refresh_token: "prototype",
    expires_in: 3600,
    token_type: "bearer",
    user: {
      id: PROTO_USER_ID,
      phone: e164.replace(/^\+/, ""),
      app_metadata: {},
      user_metadata: {},
      aud: "authenticated",
      created_at: new Date().toISOString(),
    },
  } as Session;
}

/** The profile, or the reason it couldn't be read ("couldn't read" is not "missing"). */
async function readProfile(
  userId: string,
): Promise<{ profile: CustomerProfile; error?: undefined } | { profile?: undefined; error: string }> {
  try {
    return { profile: await fetchOwnCustomerProfile(userId) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "We couldn't load your account." };
  }
}

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  /** Still `loading` because the saved session can't be refreshed without signal; it keeps trying. */
  waitingForSignal: boolean;
  supabaseConfigured: boolean;
  sendPhoneOtp: (localPhone: string) => Promise<{ e164: string; error?: string }>;
  verifyPhoneOtp: (
    e164Phone: string,
    token: string,
  ) => Promise<{ error?: string; userId?: string }>;
  /** `scope: "local"` signs out this phone only (app lock: too many wrong PINs, forgot PIN). */
  signOut: (options?: { scope?: "global" | "local" }) => Promise<void>;
  /**
   * The signed-in person's `display_name` and
   * `customer_privacy_version` (F1.2). `null` while loading or if it couldn't
   * be read; see `profileLoading` and `profileError`. Use `profileGate()`
   * to decide the Name step: an unread profile is never a missing one.
   */
  profile: CustomerProfile | null;
  /** True until the profile for the signed-in customer has been read (or failed). */
  profileLoading: boolean;
  /** Why the last read failed; cleared by a successful read. */
  profileError: string | null;
  /**
   * Read the profile again: after the Name step or an Account edit saved, or
   * as Retry after a failed read. A failed refresh keeps the last good profile.
   */
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [noSignal, setNoSignal] = useState(false);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [profileLoadedFor, setProfileLoadedFor] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  // Read for every account (F1.13, one app): a rider can switch to ordering at any
  // moment, and the ordering side asks for a name and privacy consent.
  const profileUserId = session?.user.id ?? null;

  useEffect(() => {
    if (PROTOTYPE_MODE || !supabaseConfigured) {
      setLoading(false);
      return;
    }

    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const readSession = async () => {
      const { data, error } = await supabase.auth.getSession().catch((e: unknown) => ({ data: { session: null }, error: e }));
      if (!live) return;
      // No signal while the saved session needs a refresh: the person is still signed in, so keep waiting, don't
      // show Sign in.
      if (!data.session && isAuthRetryableFetchError(error)) {
        setNoSignal(true);
        retry = setTimeout(() => void readSession(), SESSION_RETRY_MS);
        return;
      }
      setSession(data.session);
      setLoading(false);
    };
    void readSession();

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === "SIGNED_OUT") codeSignIn = false;
      setSession(next);
      if (next) setLoading(false);
      // Signed out, or the session was lost: never keep sharing a location (F5.3).
      if (!next) void stopRiderBackgroundLocation();
    });

    return () => {
      live = false;
      clearTimeout(retry);
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    setProfile(null);
    setProfileError(null);
    setProfileLoadedFor(null);
    if (!profileUserId) return;
    let cancelled = false;
    void readProfile(profileUserId).then((next) => {
      if (cancelled) return;
      setProfile(next.profile ?? null);
      setProfileError(next.error ?? null);
      setProfileLoadedFor(profileUserId);
    });
    return () => {
      cancelled = true;
    };
  }, [profileUserId]);

  const refreshProfile = useCallback(async () => {
    if (!profileUserId) return;
    // With no profile yet (a Retry), show loading again while it reads.
    if (!profile) setProfileLoadedFor(null);
    const next = await readProfile(profileUserId);
    if (next.profile) setProfile(next.profile);
    setProfileError(next.error ?? null);
    setProfileLoadedFor(profileUserId);
  }, [profileUserId, profile]);

  const sendPhoneOtp = useCallback(async (localPhone: string) => {
    const e164 = toE164Philippines(localPhone);
    if (!e164) {
      return { e164: "", error: "Check the number. It should start with 9 and have 10 digits, like 917 123 4567." };
    }
    if (PROTOTYPE_MODE) {
      // No SMS is sent; the number still has to be a valid PH mobile.
      await protoDelay(600);
      return { e164 };
    }
    const { error } = await supabase.auth.signInWithOtp({ phone: e164 });
    if (error) {
      return { e164, error: friendlyPhoneAuthError(error.message) };
    }
    return { e164 };
  }, []);

  const verifyPhoneOtp = useCallback(async (e164Phone: string, token: string) => {
    const trimmed = token.replace(/\D/g, "");
    if (trimmed.length < 4) {
      return { error: "Enter the code from your SMS." };
    }
    if (PROTOTYPE_MODE) {
      // Any 6 digits are accepted; nothing is checked against a server.
      await protoDelay(600);
      if (trimmed.length !== 6) {
        return { error: "Enter all 6 digits of the code." };
      }
      const next = prototypeSession(e164Phone);
      setSession(next);
      return { userId: next.user.id };
    }
    // Set before the call: the new session is announced before it returns.
    codeSignIn = true;
    const { data, error } = await supabase.auth.verifyOtp({
      phone: e164Phone,
      token: trimmed,
      type: "sms",
    });
    if (error) {
      codeSignIn = false;
      return { error: friendlyOtpVerifyError(error.message) };
    }
    // A fresh SMS sign-in starts the app lock over (F1.12): an old PIN left on this phone no longer counts.
    if (data.user?.id) await appLockStore.clearLock(data.user.id).catch(() => undefined);
    return { userId: data.user?.id };
  }, []);

  const signOut = useCallback(
    async (options?: { scope?: "global" | "local" }) => {
      // A skipped Location step is offered again on the next sign-in; the app lock is set up again too.
      const userId = session?.user.id;
      if (userId) await clearPlaceSkipped(userId);
      // Recent orders stay on the phone only while this account is signed in.
      if (userId) await clearRecentOrders(userId);
      // So is the saved store directory (F2.7).
      if (userId) await clearStoreCache(userId);
      if (userId) await clearCapture(userId);
      if (PROTOTYPE_MODE) {
        setSession(null);
        return;
      }
      // An online rider goes offline first, then this account's pushes stop on this phone (both need the session;
      // each gives up when offline), then the sign-out.
      // Going offline ignores the zone (the RPC clears it): reuse the presence row's, never a second lookup.
      let zoneId = "";
      const { error } = await signOutSteps({
        isOnlineRider: async () => {
          const presence = userId ? await fetchOwnRiderPresence(userId) : null;
          zoneId = presence?.zoneId ?? "";
          return presence?.online ?? false;
        },
        goOffline: async () => {
          const { error: offlineError } = await setRiderOnline({ online: false, zoneId });
          return { error: offlineError };
        },
        unregisterPush: () => pushRegistration.unregister(),
        signOut: (scope) => supabase.auth.signOut({ scope }),
        // No signal: `signOutSteps` signs this phone out instead of every device.
        isNetworkError: isAuthRetryableFetchError,
      }, { scope: options?.scope ?? "global" });
      // Only once signed out: a refused sign-out keeps the session, so it keeps its lock too.
      if (!error && userId) await appLockStore.clearLock(userId).catch(() => undefined);
    },
    [session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      waitingForSignal: loading && noSignal,
      supabaseConfigured: PROTOTYPE_MODE || supabaseConfigured,
      sendPhoneOtp,
      verifyPhoneOtp,
      signOut,
      profile,
      profileLoading: !!profileUserId && profileLoadedFor !== profileUserId,
      profileError,
      refreshProfile,
    }),
    [
      session,
      loading,
      noSignal,
      sendPhoneOtp,
      verifyPhoneOtp,
      signOut,
      profile,
      profileUserId,
      profileLoadedFor,
      profileError,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}