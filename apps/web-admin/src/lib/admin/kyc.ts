import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";
import {
  KYC_REJECTION_NOTE_MIN_CHARS,
  KycDocumentReviewStatus,
  KycStatus,
  missingKycKinds,
  missingVehicleFields,
  type KycDocumentKind as KycDocKind,
  type VehicleTier,
} from "@norte/shared";

import { fetchRiderVehicleDetails } from "./kyc-documents";

export type KycQueueRow = {
  profileId: string;
  vehicleTier: VehicleTier;
  kycStatus: string;
  submittedAt: string | null;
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
      kyc_submitted_at,
      profiles ( display_name, phone )
    `,
    )
    .in("kyc_status", [KycStatus.Pending, KycStatus.Resubmit, KycStatus.Rejected])
    .order("kyc_submitted_at", { ascending: true, nullsFirst: false });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? []).map((row) => {
    const profile = normalizeProfileJoin(row.profiles as ProfileJoin | ProfileJoin[] | null);
    return {
      profileId: row.profile_id as string,
      vehicleTier: row.vehicle_tier as VehicleTier,
      kycStatus: row.kyc_status as string,
      submittedAt: (row.kyc_submitted_at as string | null) ?? null,
      createdAt: row.created_at as string,
      displayName: profile?.display_name?.trim() || "Unnamed rider",
      phone: profile?.phone ?? null,
    };
  });
}

export async function setRiderKycStatus(profileId: string, status: KycStatus): Promise<void> {
  await assertAdmin();
  await applyKycStatus(profileId, status);
}

/** Caller has already passed `assertAdmin()`. */
async function applyKycStatus(profileId: string, status: KycStatus): Promise<void> {
  const supabase = createServiceClient();

  const { error } = await supabase
    .from("rider_profiles")
    .update({ kyc_status: status })
    .eq("profile_id", profileId);

  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Review one document. Rejecting tells the rider exactly what to fix and moves
 * the rider back to `resubmit`; the rider's next upload parks them in `draft`
 * until they submit again (trigger in 20251201090000).
 */
export async function reviewKycDocument(input: {
  riderId: string;
  kind: KycDocKind;
  status: KycDocumentReviewStatus;
  note?: string | null;
}): Promise<void> {
  const admin = await assertAdmin();
  const supabase = createServiceClient();
  const note = (input.note ?? "").trim();

  if (
    input.status === KycDocumentReviewStatus.Rejected &&
    note.length < KYC_REJECTION_NOTE_MIN_CHARS
  ) {
    throw new Error(
      `Give the rider a reason of at least ${KYC_REJECTION_NOTE_MIN_CHARS} characters.`,
    );
  }

  const { data: updated, error } = await supabase
    .from("rider_kyc_documents")
    .update({
      review_status: input.status,
      review_note: input.status === KycDocumentReviewStatus.Rejected ? note : null,
      reviewed_by: admin.userId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("rider_id", input.riderId)
    .eq("kind", input.kind)
    .select("rider_id");

  if (error) {
    throw new Error(error.message);
  }
  if (!updated || updated.length === 0) {
    throw new Error("That document has not been uploaded yet.");
  }

  if (input.status === KycDocumentReviewStatus.Rejected) {
    const { error: statusError } = await supabase
      .from("rider_profiles")
      .update({ kyc_status: KycStatus.Resubmit })
      .eq("profile_id", input.riderId);

    if (statusError) {
      throw new Error(statusError.message);
    }
  }
}

/**
 * Approve a rider only when every required document is approved and the unit
 * details satisfy the tier requirements (mirrors `rider_submit_kyc`).
 */
export async function approveRiderKycFor(profileId: string): Promise<void> {
  await assertAdmin();
  const supabase = createServiceClient();

  const { data: profile, error } = await supabase
    .from("rider_profiles")
    .select("vehicle_tier")
    .eq("profile_id", profileId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!profile) {
    throw new Error("Rider not found");
  }

  const tier = profile.vehicle_tier as VehicleTier;

  const { data: docs, error: docsError } = await supabase
    .from("rider_kyc_documents")
    .select("kind, review_status")
    .eq("rider_id", profileId);

  if (docsError) {
    throw new Error(docsError.message);
  }

  const approvedKinds = (docs ?? [])
    .filter((doc) => doc.review_status === KycDocumentReviewStatus.Approved)
    .map((doc) => doc.kind as KycDocKind);

  const missingKinds = missingKycKinds(tier, approvedKinds);
  if (missingKinds.length > 0) {
    throw new Error(`Approve every required document first (missing: ${missingKinds.join(", ")}).`);
  }

  const vehicleByRider = await fetchRiderVehicleDetails([profileId]);
  const missingFields = missingVehicleFields(tier, vehicleByRider.get(profileId) ?? null);
  if (missingFields.length > 0) {
    throw new Error(`Vehicle details incomplete: ${missingFields.join(", ")}.`);
  }

  await applyKycStatus(profileId, KycStatus.Approved);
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
