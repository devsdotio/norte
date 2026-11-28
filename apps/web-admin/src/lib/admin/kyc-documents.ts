import { createServiceClient } from "@/lib/supabase/server";
import {
  KycDocumentKind,
  kycDocumentKindLabels,
  type KycDocumentKind as KycDocKind,
} from "@sugo/shared";

const BUCKET = "kyc-documents";
const SIGNED_URL_TTL_SECONDS = 3600;

export type KycDocumentLink = {
  kind: KycDocKind;
  label: string;
  mimeType: string;
  signedUrl: string;
  uploadedAt: string;
};

type DocumentRow = {
  rider_id: string;
  kind: string;
  storage_path: string;
  mime_type: string;
  uploaded_at: string;
};

function isKycKind(value: string): value is KycDocKind {
  return (Object.values(KycDocumentKind) as string[]).includes(value);
}

export async function fetchKycDocumentsForRiders(
  riderIds: string[],
): Promise<Map<string, KycDocumentLink[]>> {
  const map = new Map<string, KycDocumentLink[]>();
  if (riderIds.length === 0) return map;

  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("rider_kyc_documents")
    .select("rider_id, kind, storage_path, mime_type, uploaded_at")
    .in("rider_id", riderIds)
    .order("uploaded_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  const rows = (data ?? []) as DocumentRow[];

  const signed = await Promise.all(
    rows.map(async (row) => {
      if (!isKycKind(row.kind)) return null;
      const { data: urlData, error: urlError } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(row.storage_path, SIGNED_URL_TTL_SECONDS);

      if (urlError || !urlData?.signedUrl) return null;

      const kind = row.kind;
      return {
        riderId: row.rider_id,
        link: {
          kind,
          label: kycDocumentKindLabels[kind],
          mimeType: row.mime_type,
          signedUrl: urlData.signedUrl,
          uploadedAt: row.uploaded_at,
        } satisfies KycDocumentLink,
      };
    }),
  );

  for (const item of signed) {
    if (!item) continue;
    const list = map.get(item.riderId) ?? [];
    list.push(item.link);
    map.set(item.riderId, list);
  }

  return map;
}