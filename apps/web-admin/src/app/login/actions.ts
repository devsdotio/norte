"use server";

import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/safe-redirect";
import { UserRole } from "@norte/shared";
import { redirect } from "next/navigation";

export type LoginState = {
  error?: string;
};

export async function signInWithEmail(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const nextPath = String(formData.get("next") ?? "/").trim() || "/";

  if (!email || !password) {
    return { error: "Enter email and password." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { error: error.message };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Sign-in failed." };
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
        "This account is not an admin. Ask ops to set profiles.role = 'admin' in Supabase.",
    };
  }

  redirect(safeNextPath(nextPath));
}