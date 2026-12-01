import { getAdminSession } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";
import { KycDocumentKind } from "@norte/shared";
import { NextRequest, NextResponse } from "next/server";

const BUCKET = "kyc-documents";

function isKycKind(value: string): value is (typeof KycDocumentKind)[keyof typeof KycDocumentKind] {
  return (Object.values(KycDocumentKind) as string[]).includes(value);
}

function normalizeMime(dbMime: string, storagePath: string): string {
  const mime = dbMime?.toLowerCase().trim() ?? "";
  if (mime && mime !== "text/plain" && mime !== "application/octet-stream") {
    return mime === "image/jpg" ? "image/jpeg" : mime;
  }
  const lower = storagePath.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".pdf")) return "application/pdf";
  return "image/jpeg";
}

function extensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "application/pdf") return "pdf";
  return "jpg";
}

/** Streams KYC uploads with correct Content-Type (RN uploads may store text/plain in Storage). */
export async function GET(request: NextRequest) {
  const riderId = request.nextUrl.searchParams.get("riderId");
  const kind = request.nextUrl.searchParams.get("kind");

  if (!riderId || !kind || !isKycKind(kind)) {
    return NextResponse.json({ error: "Invalid riderId or kind" }, { status: 400 });
  }

  const admin = await getAdminSession();
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createServiceClient();

  const { data: row, error } = await supabase
    .from("rider_kyc_documents")
    .select("storage_path, mime_type")
    .eq("rider_id", riderId)
    .eq("kind", kind)
    .maybeSingle();

  if (error || !row) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  const { data: file, error: downloadError } = await supabase.storage
    .from(BUCKET)
    .download(row.storage_path);

  if (downloadError || !file) {
    return NextResponse.json(
      { error: downloadError?.message ?? "Download failed" },
      { status: 502 },
    );
  }

  const mimeType = normalizeMime(row.mime_type, row.storage_path);
  const bytes = Buffer.from(await file.arrayBuffer());
  const filename = `${kind}.${extensionForMime(mimeType)}`;

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}