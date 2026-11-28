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

import { supabase, supabaseConfigured } from "./supabase";
import { friendlyPhoneAuthError, toE164Philippines } from "./phone";

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  loading: boolean;
  supabaseConfigured: boolean;
  sendPhoneOtp: (localPhone: string) => Promise<{ e164: string; error?: string }>;
  verifyPhoneOtp: (
    e164Phone: string,
    token: string,
  ) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supabaseConfigured) {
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
    const { error } = await supabase.auth.verifyOtp({
      phone: e164Phone,
      token: trimmed,
      type: "sms",
    });
    if (error) {
      return { error: error.message };
    }
    return {};
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      supabaseConfigured,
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