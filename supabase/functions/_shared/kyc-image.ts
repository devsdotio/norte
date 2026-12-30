/**
 * The KYC photo checks, shared by kyc-upload (F1.4) and ride-permit-upload (F4.1):
 *   1. sniffs the real bytes — a declared content type is ignored,
 *   2. bounds the size from the header before decoding,
 *   3. decodes and re-encodes to JPEG, which strips EXIF/GPS and bounds size.
 *
 * No dependencies: each function passes its Jimp decoder in, so this is tested with `pnpm test:functions`.
 */

/** The app sends JPEGs of at most 1280 px (KYC_PHOTO_MAX_EDGE_PX); this is slack. */
export const MAX_INPUT_BYTES = 4 * 1024 * 1024;
/**
 * Checked from the header before decoding. Hosted limits are 256 MB and 2 s CPU;
 * a full 12 MP photo needs about 355 MB to decode, so it is refused up front.
 * Keep in step with KYC_UPLOAD_MAX_SOURCE_EDGE_PX in @norte/shared.
 */
export const MAX_SOURCE_EDGE_PX = 1600;
export const MAX_SOURCE_PIXELS = 1600 * 1200;
export const MIN_EDGE_PX = 320;
export const MAX_EDGE_PX = 1600;
export const JPEG_QUALITY = 82;

/** The part of a Jimp image used here. */
export type DecodedImage = {
  bitmap: { width: number; height: number };
  resize(size: { w: number; h: number }): unknown;
  getBuffer(mime: "image/jpeg", options: { quality: number }): Promise<Uint8Array>;
};

export type KycImageResult =
  | { ok: true; bytes: Uint8Array; sha256: string }
  | { ok: false; status: number; error: string };

/** Fast reject for non-images; `Image.decode` is the real check. */
function sniffImageType(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  return null;
}

/** Reads dimensions from the PNG/JPEG headers without decoding the pixels. */
function readImageSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === undefined || marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null;
    const length = ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0);
    if (length < 2) return null;
    // SOF0–SOF15 carry the frame dimensions (C4/C8/CC are not frame headers).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        width: ((bytes[offset + 7] ?? 0) << 8) | (bytes[offset + 8] ?? 0),
        height: ((bytes[offset + 5] ?? 0) << 8) | (bytes[offset + 6] ?? 0),
      };
    }
    offset += 2 + length;
  }
  return null;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // Copy into a plain ArrayBuffer: encoded output is typed as ArrayBufferLike.
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

const refuse = (error: string, status: number): KycImageResult => ({ ok: false, status, error });

/** `file` is the form's `file` entry as sent; `decode` throws on an unreadable image. */
export async function processKycImage(
  file: unknown,
  decode: (bytes: Uint8Array) => Promise<DecodedImage>,
): Promise<KycImageResult> {
  if (!(file instanceof File)) {
    return refuse("No photo was sent.", 400);
  }
  if (file.size === 0) {
    return refuse("The photo is empty. Retake it.", 400);
  }
  if (file.size > MAX_INPUT_BYTES) {
    return refuse("Photo is too large. Update the Norte Rider app and retake it.", 413);
  }

  const input = new Uint8Array(await file.arrayBuffer());
  if (!sniffImageType(input)) {
    return refuse("That file is not a JPEG or PNG image.", 415);
  }

  const sourceSize = readImageSize(input);
  // No readable size means no safe way to bound the decode.
  if (!sourceSize) {
    return refuse("That image could not be read. Retake the photo.", 415);
  }
  if (
    Math.max(sourceSize.width, sourceSize.height) > MAX_SOURCE_EDGE_PX ||
    sourceSize.width * sourceSize.height > MAX_SOURCE_PIXELS
  ) {
    return refuse("Photo is too large. Update the Norte Rider app and retake it.", 413);
  }

  let image: DecodedImage;
  try {
    image = await decode(input);
  } catch {
    return refuse("That image could not be read. Retake the photo.", 415);
  }

  const width = image.bitmap.width;
  const height = image.bitmap.height;
  if (Math.min(width, height) < MIN_EDGE_PX) {
    return refuse("Photo is too small. Retake it closer to the document.", 422);
  }

  const scale = Math.min(1, MAX_EDGE_PX / Math.max(width, height));
  if (scale < 1) {
    image.resize({ w: Math.round(width * scale), h: Math.round(height * scale) });
  }

  // Pixel re-encode: no EXIF, GPS or original container metadata survives.
  const encoded = new Uint8Array(
    await image.getBuffer("image/jpeg", { quality: JPEG_QUALITY }),
  );
  return { ok: true, bytes: encoded, sha256: await sha256Hex(encoded) };
}
