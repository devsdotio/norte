import * as ImagePicker from "expo-image-picker";

import { preparePhotoForUpload } from "./photo-prep";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * The only gallery picker in the app (F3.4, decided 2026-12-04): a Padeliver
 * customer's payment screenshot can only come from their gallery. Rider
 * evidence (KYC, receipts, drop-off photos) stays camera-only; the
 * "no gallery picker" test in kyc-capture.test.ts exempts this file alone.
 */

/**
 * The customer picks a payment screenshot from their gallery. Camera-only is a
 * rider rule; a screenshot can only come from the gallery.
 */
export async function pickSellerScreenshot(): Promise<{ uri: string; mimeType: string } | { cancelled: true } | { error: string }> {
  if (PROTOTYPE_MODE) return proto.simulatedCapture();
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    return { error: "Norte needs access to your photos to add the screenshot. Allow it in your phone's Settings, then try again." };
  }
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.85, allowsEditing: false });
  if (result.canceled || !result.assets[0]) return { cancelled: true };
  const asset = result.assets[0];
  // Smaller, and without the gallery photo's EXIF/GPS data.
  return preparePhotoForUpload(asset.uri, asset.width, asset.height);
}
