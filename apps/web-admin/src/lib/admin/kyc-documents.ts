import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";
import {
  KycDocumentKind,
  KycDocumentReviewStatus,
  kycDocumentKindLabels,
  type KycDocumentKind as KycDocKind,
} from "@norte/shared";

export type KycDocumentLink = {
  kind: KycDocKind;
  label: string;
  mimeType: string;
  /** Same-origin proxy — correct Content-Type for browser preview (F1.4). */
  viewUrl: string;
  uploadedAt: string;
  reviewStatus: KycDocumentReviewStatus;
  reviewNote: string | null;
};

export type RiderVehicleDetailsRow = {
  riderId: string;
  plateNumber: string | null;
  orNumber: string | null;
  crNumber: string | null;
  make: string | null;
  model: string | null;
  color: string | null;
  franchiseNumber: string | null;
  engineNumber: string | null;
  chassisNumber: string | null;
  licenseNumber: string | null;
  licenseExpiry: string | null;
};

type DocumentRow = {
  rider_id: string;
  kind: string;
  mime_type: string;
  uploaded_at: string;
  review_status: string;
  review_note: string | null;
};

type VehicleRow = {
  rider_id: string;
  plate_number: string | null;
  or_number: string | null;
  cr_number: string | null;
  make: string | null;
  model: string | null;
  color: string | null;
  franchise_number: string | null;
  engine_number: string | null;
  chassis_number: string | null;
  license_number: string | null;
  license_expiry: string | null;
};

function isKycKind(value: string): value is KycDocKind {
  return (Object.values(KycDocumentKind) as string[]).includes(value);
}

function isReviewStatus(value: string): value is KycDocumentReviewStatus {
  return (Object.values(KycDocumentReviewStatus) as string[]).includes(value);
}

export function kycDocumentViewUrl(riderId: string, kind: KycDocKind): string {
  const params = new URLSearchParams({ riderId, kind });
  return `/api/kyc-document?${params.toString()}`;
}

export async function fetchKycDocumentsForRiders(
  riderIds: string[],
): Promise<Map<string, KycDocumentLink[]>> {
  await assertAdmin();
  const map = new Map<string, KycDocumentLink[]>();
  if (riderIds.length === 0) return map;

  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("rider_kyc_documents")
    .select("rider_id, kind, mime_type, uploaded_at, review_status, review_note")
    .in("rider_id", riderIds)
    .order("uploaded_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  for (const row of (data ?? []) as DocumentRow[]) {
    if (!isKycKind(row.kind)) continue;
    const kind = row.kind;
    const riderId = row.rider_id;
    const link: KycDocumentLink = {
      kind,
      label: kycDocumentKindLabels[kind],
      mimeType: row.mime_type,
      viewUrl: kycDocumentViewUrl(riderId, kind),
      uploadedAt: row.uploaded_at,
      reviewStatus: isReviewStatus(row.review_status)
        ? row.review_status
        : KycDocumentReviewStatus.Pending,
      reviewNote: row.review_note,
    };
    const list = map.get(riderId) ?? [];
    list.push(link);
    map.set(riderId, list);
  }

  return map;
}

export async function fetchRiderVehicleDetails(
  riderIds: string[],
): Promise<Map<string, RiderVehicleDetailsRow>> {
  await assertAdmin();
  const map = new Map<string, RiderVehicleDetailsRow>();
  if (riderIds.length === 0) return map;

  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("rider_vehicle_details")
    .select(
      "rider_id, plate_number, or_number, cr_number, make, model, color, franchise_number, engine_number, chassis_number, license_number, license_expiry",
    )
    .in("rider_id", riderIds);

  if (error) {
    throw new Error(error.message);
  }

  for (const row of (data ?? []) as VehicleRow[]) {
    map.set(row.rider_id, {
      riderId: row.rider_id,
      plateNumber: row.plate_number,
      orNumber: row.or_number,
      crNumber: row.cr_number,
      make: row.make,
      model: row.model,
      color: row.color,
      franchiseNumber: row.franchise_number,
      engineNumber: row.engine_number,
      chassisNumber: row.chassis_number,
      licenseNumber: row.license_number,
      licenseExpiry: row.license_expiry,
    });
  }

  return map;
}
