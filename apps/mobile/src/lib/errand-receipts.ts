import type { ErrandStatus } from "@norte/shared";
import * as ImagePicker from "expo-image-picker";

import { readFileAsArrayBuffer, resolveKycMime } from "./kyc-upload";
import { preparePhotoForUpload } from "./photo-prep";
import { takeLeftovers, uploadOnce } from "./upload-once";
import { supabase } from "./supabase";
import { friendlyError, orderPhotoError } from "./friendly-errors";
import { riderErrorKind, type RiderErrorKind } from "./rider-errors";
import { Platform } from "react-native";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

const BUCKET = "errand-receipts";

export type ErrandReceiptRow = {
  id: string;
  errandId: string;
  storagePath: string;
  mimeType: string;
  goodsTotalCentavos: number;
  createdAt: string;
};

type ErrandReceiptDbRow = {
  id: string;
  errand_id: string;
  storage_path: string;
  mime_type: string;
  goods_total_centavos: number;
  created_at: string;
};

export type PickedReceiptImage = { uri: string; mimeType: string };

function extensionForMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

function receiptPath(errandId: string, mime: string): string {
  const suffix = Math.random().toString(36).slice(2, 10);
  return `${errandId}/${Date.now()}-${suffix}.${extensionForMime(mime)}`;
}

/** What a receipt capture returned: the photo, nothing (rider backed out), or no camera access. */
export type ReceiptCapture = { photo: PickedReceiptImage } | { cancelled: true } | { error: string };

/**
 * F2.5 — photograph the store receipt with the in-app camera.
 *
 * Camera only, like KYC (`captureKycPhoto` in `./kyc-upload`): the receipt total
 * decides what the customer pays at the door, so it must be a photo taken on
 * the spot, never an old or edited picture from the gallery.
 */
export async function captureErrandReceiptPhoto(): Promise<ReceiptCapture> {
  return captureCameraPhoto("the receipt");
}

/**
 * Camera-only capture for errand photos (receipt, drop-off proof, ADR-031).
 * `subject` finishes "Norte needs your camera to photograph …".
 */
export async function captureCameraPhoto(subject: string): Promise<ReceiptCapture> {
  // Prototype on web: no camera, so a tap stands in for the capture.
  if (PROTOTYPE_MODE && Platform.OS === "web") return { photo: await proto.simulatedCapture() };
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    return {
      error: `Norte needs your camera to photograph ${subject}. Allow camera access in your phone's Settings, then try again.`,
    };
  }

  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ["images"],
    cameraType: ImagePicker.CameraType.back,
    quality: 0.85,
    allowsEditing: false,
  });

  if (result.canceled || !result.assets[0]) {
    return { cancelled: true };
  }

  const asset = result.assets[0];
  // Smaller and without the camera's EXIF/GPS data (ERRAND_PHOTO_MAX_EDGE_PX, re-saved as JPEG).
  return { photo: await preparePhotoForUpload(asset.uri, asset.width, asset.height) };
}

/**
 * F2.5 — upload the receipt photo, then record the real goods total.
 * The RPC moves the errand purchasing → in_transit.
 */
export async function submitErrandReceipt(input: {
  errandId: string;
  fileUri: string;
  mimeType: string;
  goodsTotalCentavos: number;
  /** F1.2 — the rider confirmed a total over the new customer's goods cap. */
  confirmOverCap?: boolean;
  /** Where the items were bought (spec 2026-12-19 §4.3), when the phone already has a fix. Never blocks the receipt. */
  purchasePoint?: { lat: number; lng: number } | null;
}): Promise<{ errand?: { id: string; status: ErrandStatus }; error?: string; kind?: RiderErrorKind }> {
  if (PROTOTYPE_MODE) return proto.submitErrandReceipt(input);
  const mimeType = resolveKycMime(input.fileUri, input.mimeType);
  // Submitting the same photo again (over-cap confirm, budget approval, a retry) reuses the first upload.
  const uploaded = await uploadOnce({
    bucket: BUCKET,
    errandId: input.errandId,
    fileUri: input.fileUri,
    newPath: () => receiptPath(input.errandId, mimeType),
    upload: async (path) => {
      let arrayBuffer: ArrayBuffer;
      try {
        arrayBuffer = await readFileAsArrayBuffer(input.fileUri);
      } catch (e) {
        return { error: e instanceof Error ? e.message : "We couldn't open that receipt photo. Please take it again." };
      }
      const { error } = await supabase.storage.from(BUCKET).upload(path, arrayBuffer, { upsert: false, contentType: mimeType });
      return error ? { error: friendlyError(error.message) } : {};
    },
  });
  if (!uploaded.path) {
    return { error: uploaded.error ?? "We couldn't upload the receipt photo. Please try again." };
  }
  const path = uploaded.path;

  const args = {
    p_errand_id: input.errandId,
    p_storage_path: path,
    p_mime_type: mimeType,
    p_goods_total_centavos: input.goodsTotalCentavos,
    p_confirm_over_cap: input.confirmOverCap ?? false,
  };
  const point = input.purchasePoint;
  let { data, error } = await supabase.rpc(
    "rider_submit_receipt",
    point ? { ...args, p_lng: point.lng, p_lat: point.lat } : args,
  );
  // A project without 20251228090000 has no location arguments: send the receipt without them.
  if (error && point && error.code === "PGRST202") {
    ({ data, error } = await supabase.rpc("rider_submit_receipt", args));
  }

  if (error) {
    // Read the raw token first: friendlyError hides unknown tokens in production.
    const kind = riderErrorKind(error.message);
    return kind ? { error: friendlyError(error.message), kind } : { error: friendlyError(error.message) };
  }
  if (!data) {
    return { error: "We couldn't save the receipt. Please try again." };
  }

  // Earlier photos of this receipt (retakes, refused submits) are no longer needed; the rider may remove their own
  // unrecorded photos (20251224090000). Best effort: a failure leaves a file behind, nothing else.
  const leftovers = takeLeftovers(BUCKET, input.errandId, path);
  if (leftovers.length > 0) void supabase.storage.from(BUCKET).remove(leftovers).catch(() => undefined);
  const row = data as { id: string; status: string };
  return { errand: { id: row.id, status: row.status as ErrandStatus } };
}

/** F2.5 — the receipt recorded for an errand, if the rider already submitted one. */
export async function fetchErrandReceipt(
  errandId: string,
): Promise<{ receipt?: ErrandReceiptRow | null; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchErrandReceipt(errandId);
  const { data, error } = await supabase
    .from("errand_receipts")
    .select("id, errand_id, storage_path, mime_type, goods_total_centavos, created_at")
    .eq("errand_id", errandId)
    .maybeSingle();

  if (error) {
    return { error: friendlyError(error.message) };
  }
  if (!data) {
    return { receipt: null };
  }

  const row = data as ErrandReceiptDbRow;
  return {
    receipt: {
      id: row.id,
      errandId: row.errand_id,
      storagePath: row.storage_path,
      mimeType: row.mime_type,
      goodsTotalCentavos: row.goods_total_centavos,
      createdAt: row.created_at,
    },
  };
}

/** F2.5 — short-lived link so the customer can view the receipt photo. */
export async function receiptSignedUrl(
  storagePath: string,
): Promise<{ url?: string; error?: string }> {
  if (PROTOTYPE_MODE) return proto.receiptSignedUrl();
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(storagePath, 60 * 60);

  if (error) {
    return { error: orderPhotoError(error.message) };
  }
  return { url: data?.signedUrl };
}
