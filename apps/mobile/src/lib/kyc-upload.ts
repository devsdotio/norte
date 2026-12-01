import {
  KycDocumentKind,
  type KycDocumentKind as KycDocKind,
  type KycDocumentReviewStatus,
} from "@norte/shared";
import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";

import { supabase } from "./supabase";

const BUCKET = "kyc-documents";
/** Reject uploads smaller than this — empty/failed RN `fetch(file://)` bodies are often tiny. */
const MIN_BYTES = 512;

export type RiderKycDocumentRow = {
  kind: KycDocKind;
  mimeType: string;
  reviewStatus: KycDocumentReviewStatus;
  reviewNote: string | null;
  uploadedAt: string;
};

/** RN `fetch(uri).blob()` often yields `text/plain`; bucket only allows image/pdf types. */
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

function extensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "application/pdf") return "pdf";
  return "jpg";
}

export function storagePathFor(riderId: string, kind: KycDocKind, mime: string): string {
  const ext = extensionForMime(mime);
  return `${riderId}/${kind}.${ext}`;
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/** Content fingerprint so ops can spot the same photo on another rider account. */
export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function readFileAsArrayBuffer(fileUri: string): Promise<ArrayBuffer> {
  const info = await FileSystem.getInfoAsync(fileUri);
  if (!info.exists) {
    throw new Error("Could not read the selected file. Try another photo.");
  }
  if ("size" in info && typeof info.size === "number" && info.size > 0 && info.size < MIN_BYTES) {
    throw new Error("Selected file is empty. Try another photo.");
  }

  const base64 = await FileSystem.readAsStringAsync(fileUri, { encoding: "base64" });
  if (!base64 || base64.length < 32) {
    throw new Error("Could not read image data. Try another photo.");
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
  return {
    uri: asset.uri,
    mimeType: resolveKycMime(asset.uri, asset.mimeType ?? asset.type),
  };
}

export async function uploadKycDocument(input: {
  riderId: string;
  kind: KycDocKind;
  fileUri: string;
  mimeType: string;
}): Promise<{ error?: string }> {
  const mimeType = resolveKycMime(input.fileUri, input.mimeType);
  const path = storagePathFor(input.riderId, input.kind, mimeType);

  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await readFileAsArrayBuffer(input.fileUri);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not read image." };
  }

  // A hashing failure must not block onboarding: the typed unit fields still
  // catch reuse even when the photo fingerprint is missing.
  const sha256 = await sha256Hex(arrayBuffer).catch(() => null);

  const { error: storageError } = await supabase.storage.from(BUCKET).upload(path, arrayBuffer, {
    upsert: true,
    contentType: mimeType,
  });

  if (storageError) {
    return { error: storageError.message };
  }

  const { error: rowError } = await supabase.from("rider_kyc_documents").upsert(
    {
      rider_id: input.riderId,
      kind: input.kind,
      storage_path: path,
      mime_type: mimeType,
      sha256,
    },
    { onConflict: "rider_id,kind" },
  );

  if (rowError) {
    return { error: rowError.message };
  }

  return {};
}

function isKycKind(value: string): value is KycDocKind {
  return (Object.values(KycDocumentKind) as string[]).includes(value);
}

export async function fetchKycDocuments(riderId: string): Promise<RiderKycDocumentRow[]> {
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
  const docs = await fetchKycDocuments(riderId);
  return docs.map((doc) => doc.kind);
}
