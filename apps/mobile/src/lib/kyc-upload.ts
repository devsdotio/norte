import {
  KycDocumentKind,
  PHASE1_REQUIRED_KYC_DOCUMENTS,
  type KycDocumentKind as KycDocKind,
} from "@norte/shared";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";

import { supabase } from "./supabase";

const BUCKET = "kyc-documents";
/** Reject uploads smaller than this — empty/failed RN `fetch(file://)` bodies are often tiny. */
const MIN_BYTES = 512;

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

export async function pickKycImage(): Promise<{ uri: string; mimeType: string } | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    return null;
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.85,
    allowsEditing: false,
  });

  if (result.canceled || !result.assets[0]) {
    return null;
  }

  const asset = result.assets[0];
  const uri = asset.uri;
  return {
    uri,
    mimeType: resolveKycMime(uri, asset.mimeType ?? asset.type),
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
    },
    { onConflict: "rider_id,kind" },
  );

  if (rowError) {
    return { error: rowError.message };
  }

  return {};
}

export async function fetchUploadedKycKinds(riderId: string): Promise<KycDocKind[]> {
  const { data, error } = await supabase
    .from("rider_kyc_documents")
    .select("kind")
    .eq("rider_id", riderId);

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? [])
    .map((row) => row.kind as KycDocKind)
    .filter((k): k is KycDocKind =>
      (Object.values(KycDocumentKind) as string[]).includes(k),
    );
}

export function hasRequiredKycDocuments(uploaded: readonly KycDocKind[]): boolean {
  return PHASE1_REQUIRED_KYC_DOCUMENTS.every((kind) => uploaded.includes(kind));
}