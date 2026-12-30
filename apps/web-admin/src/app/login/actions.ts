"use server";

import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/safe-redirect";
import { UserRole } from "@norte/shared";
import { friendlyAdminError } from "@/lib/friendly-error";

export type LoginState = {
  error?: string;
  /** Signed in: where the form goes next, behind the splash. */
  redirectTo?: string;
};

export async function signInWithEmail(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const nextPath = String(formData.get("next") ?? "/").trim() || "/";

  if (!email || !password) {
    return { error: "Please enter your email and password." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { error: friendlyAdminError(error.message, "We couldn't sign you in. Please try again.") };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "We couldn't sign you in. Please try again." };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role !== UserRole.Admin) {
    await supabase.auth.signOut();
    return {
      error:
        "This account doesn't have admin access. Ask the Norte team to give you access.",
    };
  }

  return { redirectTo: safeNextPath(nextPath) };
}