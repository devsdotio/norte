import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";
import {
  KycDocumentKind,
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
};

type DocumentRow = {
  rider_id: string;
  kind: string;
  mime_type: string;
  uploaded_at: string;
};

function isKycKind(value: string): value is KycDocKind {
  return (Object.values(KycDocumentKind) as string[]).includes(value);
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
    .select("rider_id, kind, mime_type, uploaded_at")
    .in("rider_id", riderIds)
    .order("uploaded_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  for (const row of data ?? []) {
    if (!isKycKind(row.kind)) continue;
    const kind = row.kind;
    const riderId = row.rider_id as string;
    const link: KycDocumentLink = {
      kind,
      label: kycDocumentKindLabels[kind],
      mimeType: row.mime_type as string,
      viewUrl: kycDocumentViewUrl(riderId, kind),
      uploadedAt: row.uploaded_at as string,
    };
    const list = map.get(riderId) ?? [];
    list.push(link);
    map.set(riderId, list);
  }

  return map;
}