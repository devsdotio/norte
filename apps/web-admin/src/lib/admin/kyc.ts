import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";
import { KycStatus, type VehicleTier } from "@norte/shared";

export type KycQueueRow = {
  profileId: string;
  vehicleTier: VehicleTier;
  kycStatus: string;
  createdAt: string;
  displayName: string;
  phone: string | null;
};

type ProfileJoin = { display_name: string; phone: string | null };

function normalizeProfileJoin(
  profiles: ProfileJoin | ProfileJoin[] | null,
): ProfileJoin | null {
  if (!profiles) return null;
  if (Array.isArray(profiles)) return profiles[0] ?? null;
  return profiles;
}

export async function fetchKycQueue(): Promise<KycQueueRow[]> {
  await assertAdmin();
  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("rider_profiles")
    .select(
      `
      profile_id,
      vehicle_tier,
      kyc_status,
      created_at,
      profiles ( display_name, phone )
    `,
    )
    .in("kyc_status", [KycStatus.Pending, KycStatus.Resubmit, KycStatus.Rejected])
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((row) => {
    const profile = normalizeProfileJoin(row.profiles as ProfileJoin | ProfileJoin[] | null);
    return {
      profileId: row.profile_id as string,
      vehicleTier: row.vehicle_tier as VehicleTier,
      kycStatus: row.kyc_status as string,
      createdAt: row.created_at as string,
      displayName: profile?.display_name?.trim() || "Unnamed rider",
      phone: profile?.phone ?? null,
    };
  });
}

export async function setRiderKycStatus(profileId: string, status: KycStatus): Promise<void> {
  await assertAdmin();
  const supabase = createServiceClient();

  const { error } = await supabase
    .from("rider_profiles")
    .update({ kyc_status: status })
    .eq("profile_id", profileId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function countPendingKyc(): Promise<number> {
  await assertAdmin();
  const supabase = createServiceClient();

  const { count, error } = await supabase
    .from("rider_profiles")
    .select("profile_id", { count: "exact", head: true })
    .in("kyc_status", [KycStatus.Pending, KycStatus.Resubmit]);

  if (error) {
    return 0;
  }
  return count ?? 0;
}