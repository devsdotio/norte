import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { UserRole } from "@norte/shared";

export type AdminSession = {
  userId: string;
  email: string | null;
  displayName: string;
};

export const getAdminSession = cache(async (): Promise<AdminSession | null> => {
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, display_name")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile || profile.role !== UserRole.Admin) {
    return null;
  }

  return {
    userId: user.id,
    email: user.email ?? null,
    displayName: profile.display_name?.trim() || "Admin",
  };
});

/** Call before any service-role admin operation (KYC, exports). */
export async function assertAdmin(): Promise<AdminSession> {
  const session = await getAdminSession();
  if (!session) {
    throw new Error("Admin authentication required");
  }
  return session;
}