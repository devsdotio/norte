import {
  KycDocumentKind,
  KYC_PHOTO_MAX_EDGE_PX,
  type KycDocumentKind as KycDocKind,
  type KycDocumentReviewStatus,
} from "@norte/shared";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";

import { fetchWithTimeout } from "./fetch-timeout";
import { buildMultipartBody } from "./multipart";
import { preparePhotoForUpload } from "./photo-prep";
import { supabase, supabaseAnonKey, supabaseConfigured, supabaseUrl } from "./supabase";
import { Platform } from "react-native";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/** Reject uploads smaller than this — empty/failed RN `fetch(file://)` bodies are often tiny. */
const MIN_BYTES = 512;

export type RiderKycDocumentRow = {
  kind: KycDocKind;
  mimeType: string;
  reviewStatus: KycDocumentReviewStatus;
  reviewNote: string | null;
  uploadedAt: string;
};

/** RN `fetch(uri).blob()` often yields `text/plain`; send a best-effort hint to the upload function. */
export function resolveKycMime(uri: string, reported?: string | null): string {
  const normalized = reported?.toLowerCase().trim() ?? "";
  if (
    normalized &&
    normalized !== "text/plain" &&
    normalized !== "application/octet-stream" &&
    (normalized.startsWith("image/") || normalized === "application/pdf")
  ) {
    return normalized === "image/jpg" ? "image/jpeg" : normalized;
  }

  const path = uri.split("?")[0]?.toLowerCase() ?? "";
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".webp")) return "image/webp";
  if (path.endsWith(".pdf")) return "application/pdf";
  if (path.endsWith(".heic") || path.endsWith(".heif")) return "image/jpeg";
  return "image/jpeg";
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function readFileAsArrayBuffer(fileUri: string): Promise<ArrayBuffer> {
  const info = await FileSystem.getInfoAsync(fileUri);
  if (!info.exists) {
    throw new Error("We couldn't open that photo. Please choose another one.");
  }
  if ("size" in info && typeof info.size === "number" && info.size > 0 && info.size < MIN_BYTES) {
    throw new Error("Selected file is empty. Try another photo.");
  }

  const base64 = await FileSystem.readAsStringAsync(fileUri, { encoding: "base64" });
  if (!base64 || base64.length < 32) {
    throw new Error("We couldn't open that photo. Please choose another one.");
  }

  const buffer = base64ToArrayBuffer(base64);
  if (buffer.byteLength < MIN_BYTES) {
    throw new Error("Image upload failed — file too small. Pick the photo again.");
  }
  return buffer;
}

/**
 * Every KYC image is captured inside the app (F1.4/F1.5): the camera opens
 * directly with no library option, so evidence can never come from the gallery.
 * Documents use the rear lens; the selfie uses the front lens.
 */
export async function captureKycPhoto(
  kind: KycDocKind,
): Promise<{ uri: string; mimeType: string } | null> {
  // Prototype on web: no camera, so a tap stands in for the capture.
  if (PROTOTYPE_MODE && Platform.OS === "web") return proto.simulatedCapture();
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    return null;
  }

  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ["images"],
    cameraType:
      kind === KycDocumentKind.Selfie
        ? ImagePicker.CameraType.front
        : ImagePicker.CameraType.back,
    quality: 0.85,
    allowsEditing: false,
  });

  if (result.canceled || !result.assets[0]) {
    return null;
  }

  const asset = result.assets[0];
  // Full-size photos are too big for the upload function: KYC_PHOTO_MAX_EDGE_PX, re-saved as JPEG.
  return preparePhotoForUpload(asset.uri, asset.width, asset.height, KYC_PHOTO_MAX_EDGE_PX);
}

/**
 * Uploads go through the `kyc-upload` Edge Function: it validates the real
 * bytes, re-encodes to a metadata-free JPEG and writes the row with a
 * server-computed hash. The bucket rejects direct client writes.
 * `notSent`: no answer came back (no signal), so the same photo is worth sending again. A refusal needs a new photo.
 */
export async function uploadKycDocument(input: {
  kind: KycDocKind;
  fileUri: string;
  mimeType: string;
}): Promise<{ error?: string; notSent?: boolean }> {
  if (PROTOTYPE_MODE) return proto.uploadKycDocument(input);
  if (!supabaseConfigured) {
    return { error: "Photo uploads aren't available right now. Please try again later." };
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken && sessionError) {
    // The session couldn't be refreshed without signal: still signed in.
    return { error: "No connection. Your photo is kept: check your signal, then tap Send again.", notSent: true };
  }
  if (!accessToken) {
    return { error: "You've been signed out. Please sign in again." };
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFileAsArrayBuffer(input.fileUri));
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : "We couldn't open that photo. Please take it again." };
  }

  // Not FormData: Expo's fetch rejects React Native `{ uri }` parts (see multipart.ts).
  const { body, contentType } = buildMultipartBody(
    { kind: input.kind },
    {
      field: "file",
      filename: `${input.kind}.jpg`,
      type: resolveKycMime(input.fileUri, input.mimeType),
      bytes,
    },
  );

  let response: Response;
  try {
    response = await fetchWithTimeout(`${supabaseUrl}/functions/v1/kyc-upload`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: supabaseAnonKey,
        "Content-Type": contentType,
      },
      body,
    });
  } catch (err: unknown) {
    // Show the real reason; a blanket "check your connection" hid a code bug before.
    const reason = err instanceof Error ? err.message : String(err);
    return { error: `We couldn't send the photo (${reason}). It's kept: check your signal, then tap Send again.`, notSent: true };
  }

  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) {
    return { error: payload?.error ?? `Upload failed (${response.status}).` };
  }

  return {};
}

function isKycKind(value: string): value is KycDocKind {
  return (Object.values(KycDocumentKind) as string[]).includes(value);
}

export async function fetchKycDocuments(riderId: string): Promise<RiderKycDocumentRow[]> {
  if (PROTOTYPE_MODE) return proto.fetchKycDocuments();
  const { data, error } = await supabase
    .from("rider_kyc_documents")
    .select("kind, mime_type, review_status, review_note, uploaded_at")
    .eq("rider_id", riderId)
    .order("uploaded_at", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? [])
    .filter((row) => isKycKind(row.kind as string))
    .map((row) => ({
      kind: row.kind as KycDocKind,
      mimeType: (row.mime_type as string) ?? "image/jpeg",
      reviewStatus: (row.review_status as KycDocumentReviewStatus) ?? "pending",
      reviewNote: (row.review_note as string | null) ?? null,
      uploadedAt: row.uploaded_at as string,
    }));
}

export async function fetchUploadedKycKinds(riderId: string): Promise<KycDocKind[]> {
  if (PROTOTYPE_MODE) return (await proto.fetchKycDocuments()).map((doc) => doc.kind);
  const docs = await fetchKycDocuments(riderId);
  return docs.map((doc) => doc.kind);
}
