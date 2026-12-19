import { ERRAND_PHOTO_MAX_EDGE_PX, fitLongEdge } from "@norte/shared";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

/**
 * Shrinks a photo to `maxEdge` on its long edge and re-saves it as JPEG before upload (also converts HEIC).
 * Re-saving writes a new file without the original's EXIF metadata, so the GPS position a camera may have
 * recorded is not uploaded. Every photo the app uploads goes through here.
 */
export async function preparePhotoForUpload(
  uri: string,
  width: number | undefined,
  height: number | undefined,
  maxEdge: number = ERRAND_PHOTO_MAX_EDGE_PX,
): Promise<{ uri: string; mimeType: string }> {
  const context = ImageManipulator.manipulate(uri);
  const size = fitLongEdge(width ?? 0, height ?? 0, maxEdge);
  if (size) context.resize(size);
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  return { uri: saved.uri, mimeType: "image/jpeg" };
}
