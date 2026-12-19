import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";
import {
  KycStatus,
  governmentIdTypeLabels,
  isGovernmentIdType,
  type KycDocumentKind as KycDocKind,
  type VehicleTier,
} from "@norte/shared";

export type KycQueueRow = {
  profileId: string;
  vehicleTier: VehicleTier;
  kycStatus: string;
  submittedAt: string | null;
  createdAt: string;
  displayName: string;
  phone: string | null;
  /** Reason given with the current rejection, if any. */
  statusNote: string | null;
  identity: KycIdentity | null;
};

export type KycIdentity = {
  legalName: string;
  birthdate: string;
  idTypeLabel: string;
  idNumber: string;
};

type IdentityJoin = {
  first_name: string;
  middle_name: string | null;
  last_name: string;
  birthdate: string;
  government_id_type: string;
  government_id_number: string;
};

function mapIdentity(join: IdentityJoin | IdentityJoin[] | null): KycIdentity | null {
  const row = Array.isArray(join) ? (join[0] ?? null) : join;
  if (!row) return null;
  return {
    legalName: [row.first_name, row.middle_name, row.last_name].filter(Boolean).join(" "),
    birthdate: row.birthdate,
    idTypeLabel: isGovernmentIdType(row.government_id_type)
      ? governmentIdTypeLabels[row.government_id_type]
      : row.government_id_type,
    idNumber: row.government_id_number,
  };
}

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
      kyc_status_note,
      rider_identities ( first_name, middle_name, last_name, birthdate, government_id_type, government_id_number ),
      profiles!rider_profiles_profile_id_fkey ( display_name, phone )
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
      statusNote: (row.kyc_status_note as string | null) ?? null,
      identity: mapIdentity(row.rider_identities as IdentityJoin | IdentityJoin[] | null),
    };
  });
}

/**
 * Ops state changes. `admin_set_rider_status` validates the transition, checks
 * completeness and identity claims on approval, and records the reason (F1.8).
 */
export async function setRiderStatus(
  profileId: string,
  status: KycStatus,
  options: { note?: string | null; submittedAt?: string | null } = {},
): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_set_rider_status", {
    p_admin_id: admin.userId,
    p_rider_id: profileId,
    p_status: status,
    p_note: options.note?.trim() || null,
    p_submitted_at: options.submittedAt ?? null,
  });

  if (error) {
    throw new Error(error.message);
  }
}

/** Frees ID numbers held by a rejected application that used someone else's. */
export async function releaseRiderClaims(profileId: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_release_rider_claims", {
    p_admin_id: admin.userId,
    p_rider_id: profileId,
  });

  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Review one document. Rejecting tells the rider exactly what to fix and moves
 * them to `resubmit`. `submittedAt` pins the decision to what is on screen.
 */
export async function reviewKycDocument(input: {
  riderId: string;
  kind: KycDocKind;
  approve: boolean;
  note?: string | null;
  submittedAt: string | null;
}): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_review_kyc_document", {
    p_admin_id: admin.userId,
    p_rider_id: input.riderId,
    p_kind: input.kind,
    p_approve: input.approve,
    p_note: input.note?.trim() || null,
    p_submitted_at: input.submittedAt,
  });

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
