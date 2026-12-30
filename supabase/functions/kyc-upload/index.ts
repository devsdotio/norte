import { createClient } from "jsr:@supabase/supabase-js@2";
// Pure-JS codecs: ImageScript's main entry loads native Node binaries that the
// edge runtime cannot require, so it crashes the worker on import.
import { Buffer } from "node:buffer";
import { createJimp } from "npm:@jimp/core@1.6.0";
import jpeg from "npm:@jimp/js-jpeg@1.6.0";
import png from "npm:@jimp/js-png@1.6.0";
import { methods as resize } from "npm:@jimp/plugin-resize@1.6.0";

import { processKycImage } from "../_shared/kyc-image.ts";

// Only the parts used here: the full `jimp` bundle spends most of a cold start
// (hosted limit: 2 s CPU, 256 MB) loading formats and plugins we never call.
const Jimp = createJimp({ formats: [jpeg, png], plugins: [resize] });

/**
 * KYC upload endpoint (F1.4).
 *
 * The bucket no longer accepts client writes. The rider app posts the capture
 * here instead, and this function:
 *   1. authenticates the JWT (no caller-supplied rider id or path),
 *   2-3. checks and re-encodes the image (_shared/kyc-image.ts),
 *   4. stores a new object (service role) and records it through
 *      kyc_record_upload(), which refuses riders who are under review, approved
 *      or suspended (F1.8) and keeps the server-computed SHA-256.
 */

const BUCKET = "kyc-documents";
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

  const checked = await processKycImage(form.get("file"), (input) => Jimp.fromBuffer(Buffer.from(input)));
  if (!checked.ok) {
    return json({ error: checked.error }, checked.status);
  }
  const { bytes: encoded, sha256 } = checked;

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
