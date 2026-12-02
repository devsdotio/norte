import type { Session, User } from "@supabase/supabase-js";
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

import { clearPlaceSkipped } from "./customer-address";
import { supabase, supabaseConfigured } from "./supabase";
import { friendlyOtpVerifyError, friendlyPhoneAuthError, toE164Philippines } from "./phone";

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

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  supabaseConfigured: boolean;
  sendPhoneOtp: (localPhone: string) => Promise<{ e164: string; error?: string }>;
  verifyPhoneOtp: (
    e164Phone: string,
    token: string,
  ) => Promise<{ error?: string; userId?: string }>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (PROTOTYPE_MODE || !supabaseConfigured) {
      setLoading(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  const sendPhoneOtp = useCallback(async (localPhone: string) => {
    const e164 = toE164Philippines(localPhone);
    if (!e164) {
      return { e164: "", error: "Enter a valid Philippine mobile number." };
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
    const { data, error } = await supabase.auth.verifyOtp({
      phone: e164Phone,
      token: trimmed,
      type: "sms",
    });
    if (error) {
      return { error: friendlyOtpVerifyError(error.message) };
    }
    return { userId: data.user?.id };
  }, []);

  const signOut = useCallback(async () => {
    // A skipped Location step is offered again on the next sign-in.
    const userId = session?.user.id;
    if (userId) await clearPlaceSkipped(userId);
    if (PROTOTYPE_MODE) {
      setSession(null);
      return;
    }
    await supabase.auth.signOut();
  }, [session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      supabaseConfigured: PROTOTYPE_MODE || supabaseConfigured,
      sendPhoneOtp,
      verifyPhoneOtp,
      signOut,
    }),
    [session, loading, sendPhoneOtp, verifyPhoneOtp, signOut],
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