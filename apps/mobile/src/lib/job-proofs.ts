import { PinKind } from "@norte/shared";

import { readFileAsArrayBuffer, resolveKycMime } from "./kyc-upload";
import { takeLeftovers, uploadOnce } from "./upload-once";
import { supabase } from "./supabase";
import { friendlyError, orderPhotoError } from "./friendly-errors";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * Proof of delivery + "Pin was wrong" (ADR-031, F3.4). Server:
 * 20251204190000 (`job_proofs`, `job_pin_reports`, private bucket `job-proofs`).
 */

const BUCKET = "job-proofs";

export type DropoffProof = { storagePath: string; createdAt: string };

function extensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

/** Upload the drop-off photo, then record it. A retake replaces the earlier one. */
export async function submitDropoffProof(input: {
  errandId: string;
  fileUri: string;
  mimeType: string;
}): Promise<{ proof?: DropoffProof; error?: string }> {
  if (PROTOTYPE_MODE) return proto.submitDropoffProof(input.errandId);
  const mimeType = resolveKycMime(input.fileUri, input.mimeType);
  // A retry after a failed save reuses the upload: riders can't delete files in this bucket.
  const uploaded = await uploadOnce({
    bucket: BUCKET,
    errandId: input.errandId,
    fileUri: input.fileUri,
    newPath: () => {
      const suffix = Math.random().toString(36).slice(2, 10);
      return `${input.errandId}/dropoff-${Date.now()}-${suffix}.${extensionForMime(mimeType)}`;
    },
    upload: async (path) => {
      let bytes: ArrayBuffer;
      try {
        bytes = await readFileAsArrayBuffer(input.fileUri);
      } catch (e) {
        return { error: e instanceof Error ? e.message : "We couldn't open that photo. Please take it again." };
      }
      const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { upsert: false, contentType: mimeType });
      return error ? { error: friendlyError(error.message) } : {};
    },
  });
  if (!uploaded.path) {
    return { error: uploaded.error ?? "We couldn't upload the photo. Please try again." };
  }
  const path = uploaded.path;
  // A retake replaces the recorded photo; the one it replaces is removed afterwards (20251224090000).
  const previous = await fetchDropoffProof(input.errandId);
  const previousPath = previous.proof?.storagePath ?? null;

  const { data, error } = await supabase.rpc("rider_submit_dropoff_proof", {
    p_errand_id: input.errandId,
    p_storage_path: path,
    p_mime_type: mimeType,
  });
  if (error) {
    return { error: friendlyError(error.message) };
  }
  const row = data as { storage_path: string; created_at: string } | null;
  if (!row) {
    return { error: "We couldn't save the photo. Please try again." };
  }
  const leftovers = takeLeftovers(BUCKET, input.errandId, row.storage_path);
  if (previousPath && previousPath !== row.storage_path && !leftovers.includes(previousPath)) leftovers.push(previousPath);
  // Best effort: a failure leaves a file behind, nothing else.
  if (leftovers.length > 0) void supabase.storage.from(BUCKET).remove(leftovers).catch(() => undefined);
  return { proof: { storagePath: row.storage_path, createdAt: row.created_at } };
}

/** The drop-off photo recorded for an errand, if any (the rider and the customer can read it). */
export async function fetchDropoffProof(
  errandId: string,
): Promise<{ proof?: DropoffProof | null; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchDropoffProof(errandId);
  const { data, error } = await supabase
    .from("job_proofs")
    .select("storage_path, created_at")
    .eq("job_kind", "errand")
    .eq("job_id", errandId)
    .eq("kind", "dropoff")
    .maybeSingle();

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { proof: null };
  }
  const row = data as { storage_path: string; created_at: string };
  return { proof: { storagePath: row.storage_path, createdAt: row.created_at } };
}

/** Short-lived link to view a proof photo. */
export async function proofSignedUrl(storagePath: string): Promise<{ url?: string; error?: string }> {
  if (PROTOTYPE_MODE) return proto.proofSignedUrl();
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(storagePath, 60 * 60);
  if (error) {
    return { error: orderPhotoError(error.message) };
  }
  return { url: data?.signedUrl };
}

/** The rider says a pin was wrong. The fee stays as quoted; ops follows up. */
export async function reportWrongPin(input: {
  errandId: string;
  pin: PinKind;
  note: string;
}): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.reportWrongPin(input.errandId, input.pin);
  const { error } = await supabase.rpc("rider_report_wrong_pin", {
    p_errand_id: input.errandId,
    p_pin: input.pin,
    p_note: input.note.trim() || null,
  });
  if (error) {
    return { error: friendlyError(error.message) };
  }
  return {};
}

/** Pins this rider already reported, as `${errandId}:${pin}`. */
export async function fetchMyPinReports(errandIds: string[]): Promise<Set<string>> {
  if (errandIds.length === 0) return new Set();
  if (PROTOTYPE_MODE) return proto.fetchMyPinReports();
  const { data, error } = await supabase
    .from("job_pin_reports")
    .select("job_id, pin")
    .eq("job_kind", "errand")
    .in("job_id", errandIds);
  if (error || !data) return new Set();
  return new Set((data as { job_id: string; pin: string }[]).map((row) => `${row.job_id}:${row.pin}`));
}

/* ------------------------------------------------------------------ */
/* Seller-paid proof (Padeliver, F3.4)                                 */
/* ------------------------------------------------------------------ */

export type SellerProof = { storagePath: string | null; note: string | null };

/**
 * Upload the screenshot (if any), then record the proof. Sends the whole proof:
 * the screenshot replaces any earlier one, and the note too.
 */
export async function attachSellerProof(input: {
  errandId: string;
  screenshot: { uri: string; mimeType: string } | null;
  note: string;
}): Promise<{ proof?: SellerProof; error?: string }> {
  if (PROTOTYPE_MODE) return proto.attachSellerProof(input.errandId, input.screenshot != null, input.note);
  // The screenshot this replaces (if any) is removed afterwards, so the rider can't still open it.
  const previous = await fetchSellerProof(input.errandId);
  const previousPath = previous.proof?.storagePath ?? null;
  let path: string | null = null;
  if (input.screenshot) {
    const mimeType = resolveKycMime(input.screenshot.uri, input.screenshot.mimeType);
    const suffix = Math.random().toString(36).slice(2, 10);
    path = `${input.errandId}/seller-${Date.now()}-${suffix}.${extensionForMime(mimeType)}`;
    let bytes: ArrayBuffer;
    try {
      bytes = await readFileAsArrayBuffer(input.screenshot.uri);
    } catch {
      return { error: "We couldn't open that screenshot. Please pick it again." };
    }
    const { error: storageError } = await supabase.storage.from(BUCKET).upload(path, bytes, {
      upsert: false,
      contentType: mimeType,
    });
    if (storageError) {
      return { error: friendlyError(storageError.message) };
    }
  }

  const { data, error } = await supabase.rpc("customer_attach_seller_proof", {
    p_errand_id: input.errandId,
    p_storage_path: path,
    p_note: input.note.trim() || null,
  });
  if (error) {
    if (path) await supabase.storage.from(BUCKET).remove([path]);
    return { error: friendlyError(error.message) };
  }
  const row = data as { storage_path: string | null; note: string | null } | null;
  if (previousPath && previousPath !== row?.storage_path) {
    // Best effort: the new proof stands even if the old file can't be removed.
    await supabase.storage.from(BUCKET).remove([previousPath]);
  }
  return { proof: { storagePath: row?.storage_path ?? null, note: row?.note ?? null } };
}

/** The seller-paid proof on a Padeliver errand, if any (its customer and rider can read it). */
export async function fetchSellerProof(errandId: string): Promise<{ proof?: SellerProof | null; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchSellerProof(errandId);
  const { data, error } = await supabase
    .from("errand_seller_proofs")
    .select("storage_path, note")
    .eq("errand_id", errandId)
    .maybeSingle();
  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) return { proof: null };
  const row = data as { storage_path: string | null; note: string | null };
  return { proof: { storagePath: row.storage_path, note: row.note } };
}
