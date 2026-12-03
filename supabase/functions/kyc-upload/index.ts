import { createClient } from "jsr:@supabase/supabase-js@2";
// Pure-JS codecs: ImageScript's main entry loads native Node binaries that the
// edge runtime cannot require, so it crashes the worker on import.
import { Buffer } from "node:buffer";
import { createJimp } from "npm:@jimp/core@1.6.0";
import jpeg from "npm:@jimp/js-jpeg@1.6.0";
import png from "npm:@jimp/js-png@1.6.0";
import { methods as resize } from "npm:@jimp/plugin-resize@1.6.0";

// Only the parts used here: the full `jimp` bundle spends most of a cold start
// (hosted limit: 2 s CPU, 256 MB) loading formats and plugins we never call.
const Jimp = createJimp({ formats: [jpeg, png], plugins: [resize] });

/**
 * KYC upload endpoint (F1.4).
 *
 * The bucket no longer accepts client writes. The rider app posts the capture
 * here instead, and this function:
 *   1. authenticates the JWT (no caller-supplied rider id or path),
 *   2. sniffs the real bytes — a declared content type is ignored,
 *   3. decodes and re-encodes to JPEG, which strips EXIF/GPS and bounds size,
 *   4. stores a new object (service role) and records it through
 *      kyc_record_upload(), which refuses riders who are under review, approved
 *      or suspended (F1.8) and keeps the server-computed SHA-256.
 */

const BUCKET = "kyc-documents";
/** The app sends JPEGs of at most 1280 px (KYC_PHOTO_MAX_EDGE_PX); this is slack. */
const MAX_INPUT_BYTES = 4 * 1024 * 1024;
/**
 * Checked from the header before decoding. Hosted limits are 256 MB and 2 s CPU;
 * a full 12 MP photo needs about 355 MB to decode, so it is refused up front.
 * Keep in step with KYC_UPLOAD_MAX_SOURCE_EDGE_PX in @norte/shared.
 */
const MAX_SOURCE_EDGE_PX = 1600;
const MAX_SOURCE_PIXELS = 1600 * 1200;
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
  "vehicle_photo",
]);

/** Mirrors canEditKyc() in @norte/shared. */
const EDITABLE_STATUSES = new Set(["draft", "resubmit", "rejected"]);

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

  const service = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Fail before decoding a large image; kyc_record_upload is the real gate.
  const { data: rider } = await service
    .from("rider_profiles")
    .select("kyc_status")
    .eq("profile_id", userId)
    .maybeSingle();
  if (!rider) {
    return json({ error: "Start your rider registration first." }, 409);
  }
  if (!EDITABLE_STATUSES.has(rider.kyc_status)) {
    return json(
      { error: "Your documents are locked while they are under review or after approval." },
      409,
    );
  }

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
    return json({ error: "Photo is too large. Update the Norte Rider app and retake it." }, 413);
  }

  const input = new Uint8Array(await file.arrayBuffer());
  if (!sniffImageType(input)) {
    return json({ error: "That file is not a JPEG or PNG image." }, 415);
  }

  const sourceSize = readImageSize(input);
  // No readable size means no safe way to bound the decode.
  if (!sourceSize) {
    return json({ error: "That image could not be read. Retake the photo." }, 415);
  }
  if (
    Math.max(sourceSize.width, sourceSize.height) > MAX_SOURCE_EDGE_PX ||
    sourceSize.width * sourceSize.height > MAX_SOURCE_PIXELS
  ) {
    return json({ error: "Photo is too large. Update the Norte Rider app and retake it." }, 413);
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
  // A new object per capture: an upload can never overwrite evidence in place.
  const storagePath = `${userId}/${kind}/${crypto.randomUUID()}.jpg`;

  const { error: uploadError } = await service.storage
    .from(BUCKET)
    .upload(storagePath, encoded, { upsert: false, contentType: "image/jpeg" });

  if (uploadError) {
    return json({ error: "Could not store the photo. Try again." }, 502);
  }

  // Re-checks the rider's status under a row lock and swaps the row atomically.
  const { data: previousPath, error: recordError } = await service.rpc("kyc_record_upload", {
    p_rider_id: userId,
    p_kind: kind,
    p_storage_path: storagePath,
    p_sha256: sha256,
  });

  if (recordError) {
    // A SQLSTATE means Postgres rolled back. Without one (timeout, dropped
    // connection) the row may already point at this object, so keep it.
    if (/^[0-9A-Z]{5}$/.test(recordError.code ?? "")) {
      await service.storage.from(BUCKET).remove([storagePath]);
    }
    return recordError.code === "42501"
      ? json({ error: recordError.message }, 409)
      : json({ error: "Could not save the photo. Try again." }, 502);
  }

  if (typeof previousPath === "string" && previousPath !== storagePath) {
    await service.storage.from(BUCKET).remove([previousPath]);
  }

  return json({ ok: true, kind, sha256, bytes: encoded.length });
});
