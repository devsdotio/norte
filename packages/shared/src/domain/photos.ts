/**
 * Photos the app uploads (receipts, drop-off proof, chat, a customer's payment screenshot) are shrunk on the phone
 * and re-saved as JPEG first: a 12 MP capture is several MB on mobile data, and re-saving drops the EXIF metadata,
 * including the GPS position the camera may have written. 1600 px on the long edge keeps a long store receipt
 * readable. KYC photos use their own, smaller limit (`KYC_PHOTO_MAX_EDGE_PX`, tied to the `kyc-upload` function).
 */
export const ERRAND_PHOTO_MAX_EDGE_PX = 1600;

/** Target size to fit `maxEdge` on the long edge, or null when the photo already fits (or its size is unknown). */
export function fitLongEdge(
  width: number,
  height: number,
  maxEdge: number,
): { width: number } | { height: number } | null {
  if (!(width > 0 && height > 0)) return null;
  if (Math.max(width, height) <= maxEdge) return null;
  return width >= height ? { width: maxEdge } : { height: maxEdge };
}
