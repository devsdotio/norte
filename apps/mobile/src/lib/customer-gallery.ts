import * as ImagePicker from "expo-image-picker";

import { preparePhotoForUpload } from "./photo-prep";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * The only gallery pickers in the app: a Padeliver customer's payment screenshot (F3.4, decided 2026-12-04) and
 * a Pabili customer's photos of what to buy (F2.1, spec 2026-12-19 §1: "camera or gallery"). Both are the
 * customer's own pictures. Rider evidence (KYC, receipts, drop-off photos) stays camera-only; the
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

/**
 * The customer adds a photo of what to buy (F2.1): a picture of the item, a shelf or a handwritten list, from the
 * camera or the gallery. Shrunk and stripped of EXIF/GPS like every uploaded photo.
 */
export async function pickItemPhoto(
  source: "camera" | "library",
): Promise<{ uri: string; mimeType: string } | { cancelled: true } | { error: string }> {
  if (PROTOTYPE_MODE) {
    // No real file in the prototype: a placeholder picture stands in for it.
    await proto.simulatedCapture();
    return { uri: proto.itemPhotoPlaceholder("Your photo"), mimeType: "image/jpeg" };
  }
  const permission =
    source === "camera"
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    return {
      error:
        source === "camera"
          ? "Norte needs the camera to take the photo. Allow it in your phone's Settings, then try again."
          : "Norte needs access to your photos to add one. Allow it in your phone's Settings, then try again.",
    };
  }
  const options = { mediaTypes: ["images" as const], quality: 0.85, allowsEditing: false };
  const result =
    source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets[0]) return { cancelled: true };
  const asset = result.assets[0];
  return preparePhotoForUpload(asset.uri, asset.width, asset.height);
}
