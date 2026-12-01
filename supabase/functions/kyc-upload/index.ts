import { createClient } from "jsr:@supabase/supabase-js@2";
// Pure-JS codecs: ImageScript's main entry loads native Node binaries that the
// edge runtime cannot require, so it crashes the worker on import.
import { Buffer } from "node:buffer";
import { Jimp } from "npm:jimp@1.6.0";

/**
 * KYC upload endpoint (F1.4).
 *
 * The bucket no longer accepts client writes. The rider app posts the capture
 * here instead, and this function:
 *   1. authenticates the JWT (no caller-supplied rider id or path),
 *   2. sniffs the real bytes — a declared content type is ignored,
 *   3. decodes and re-encodes to JPEG, which strips EXIF/GPS and bounds size,
 *   4. stores the object (service role) and upserts the metadata row with a
 *      server-computed SHA-256 for cross-account duplicate detection.
 */

const BUCKET = "kyc-documents";
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
/** Header-declared size cap, checked before decode (decompression-bomb guard). */
const MAX_SOURCE_EDGE_PX = 12000;
const MAX_SOURCE_PIXELS = 32_000_000;
const MIN_EDGE_PX = 320;
const MAX_EDGE_PX = 1600;
const JPEG_QUALITY = 82;

const KINDS = new Set([
  "government_id",
  "drivers_license_front",
  "drivers_license_back",
  "vehicle_or",
  "vehicle_cr",
  "selfie",
]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

/** Fast reject for non-images; `Image.decode` is the real check. */
function sniffImageType(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  return null;
}

/** Reads dimensions from the PNG/JPEG headers without decoding the pixels. */
function readImageSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === undefined || marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null;
    const length = ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0);
    if (length < 2) return null;
    // SOF0–SOF15 carry the frame dimensions (C4/C8/CC are not frame headers).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        width: ((bytes[offset + 7] ?? 0) << 8) | (bytes[offset + 8] ?? 0),
        height: ((bytes[offset + 5] ?? 0) << 8) | (bytes[offset + 6] ?? 0),
      };
    }
    offset += 2 + length;
  }
  return null;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // Copy into a plain ArrayBuffer: encoded output is typed as ArrayBufferLike.
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ error: "Upload service is not configured." }, 500);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) {
    return json({ error: "Unauthorized." }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: authError } = await userClient.auth.getUser();
  if (authError || !userData.user) {
    return json({ error: "Unauthorized." }, 401);
  }
  const userId = userData.user.id;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "Expected multipart form data." }, 400);
  }

  const kind = String(form.get("kind") ?? "");
  if (!KINDS.has(kind)) {
    return json({ error: "Unknown document kind." }, 400);
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return json({ error: "No photo was sent." }, 400);
  }
  if (file.size === 0) {
    return json({ error: "The photo is empty. Retake it." }, 400);
  }
  if (file.size > MAX_INPUT_BYTES) {
    return json({ error: "Photo is larger than 10 MB." }, 413);
  }

  const input = new Uint8Array(await file.arrayBuffer());
  if (!sniffImageType(input)) {
    return json({ error: "That file is not a JPEG or PNG image." }, 415);
  }

  const sourceSize = readImageSize(input);
  if (
    sourceSize &&
    (Math.max(sourceSize.width, sourceSize.height) > MAX_SOURCE_EDGE_PX ||
      sourceSize.width * sourceSize.height > MAX_SOURCE_PIXELS)
  ) {
    return json({ error: "Photo resolution is too large. Retake it at a normal zoom." }, 413);
  }

  let image;
  try {
    image = await Jimp.fromBuffer(Buffer.from(input));
  } catch {
    return json({ error: "That image could not be read. Retake the photo." }, 415);
  }

  const width = image.bitmap.width;
  const height = image.bitmap.height;
  if (Math.min(width, height) < MIN_EDGE_PX) {
    return json({ error: "Photo is too small. Retake it closer to the document." }, 422);
  }

  const scale = Math.min(1, MAX_EDGE_PX / Math.max(width, height));
  if (scale < 1) {
    image.resize({ w: Math.round(width * scale), h: Math.round(height * scale) });
  }

  // Pixel re-encode: no EXIF, GPS or original container metadata survives.
  const encoded = new Uint8Array(
    await image.getBuffer("image/jpeg", { quality: JPEG_QUALITY }),
  );
  const sha256 = await sha256Hex(encoded);
  const storagePath = `${userId}/${kind}.jpg`;

  const service = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // A previous upload at another extension (.png, legacy paths) is orphaned by
  // the canonical .jpg name; remove it so the bucket does not accumulate copies.
  const { data: existing } = await service
    .from("rider_kyc_documents")
    .select("storage_path")
    .eq("rider_id", userId)
    .eq("kind", kind)
    .maybeSingle();

  if (existing?.storage_path && existing.storage_path !== storagePath) {
    await service.storage.from(BUCKET).remove([existing.storage_path]);
  }

  const { error: uploadError } = await service.storage
    .from(BUCKET)
    .upload(storagePath, encoded, { upsert: true, contentType: "image/jpeg" });

  if (uploadError) {
    return json({ error: uploadError.message }, 502);
  }

  // Service-role writes skip the table's review guard, so reset it explicitly:
  // a replaced document always restarts review and leaves the rider in draft.
  const { error: rowError } = await service.from("rider_kyc_documents").upsert(
    {
      rider_id: userId,
      kind,
      storage_path: storagePath,
      mime_type: "image/jpeg",
      sha256,
      review_status: "pending",
      review_note: null,
      reviewed_by: null,
      reviewed_at: null,
      uploaded_at: new Date().toISOString(),
    },
    { onConflict: "rider_id,kind" },
  );

  if (rowError) {
    return json({ error: rowError.message }, 502);
  }

  await service
    .from("rider_profiles")
    .update({ kyc_status: "draft", updated_at: new Date().toISOString() })
    .eq("profile_id", userId)
    .neq("kyc_status", "draft");

  return json({ ok: true, kind, sha256, bytes: encoded.length });
});
