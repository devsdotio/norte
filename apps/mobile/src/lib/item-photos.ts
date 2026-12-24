import { ITEM_PHOTOS_BUCKET } from "@norte/shared";

import { friendlyError, orderPhotoError } from "./friendly-errors";
import { readFileAsArrayBuffer } from "./kyc-upload";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/*
 * Photos of what to buy (F2.1). Server: 20251229090000_item_photos.sql. The customer uploads to their own folder
 * while still on step 1 (so ordering never waits on it), then attaches the uploads right after the errand exists.
 * The customer and the errand's rider read them; every write goes through Storage policies or the attach RPC.
 */

/** Uploads a prepared photo (already shrunk and stripped by `preparePhotoForUpload`) to `path`. */
export async function uploadItemPhoto(
  path: string,
  photo: { uri: string; mimeType: string },
): Promise<{ path?: string; error?: string }> {
  if (PROTOTYPE_MODE) return proto.uploadItemPhoto(path);
  let bytes: ArrayBuffer;
  try {
    bytes = await readFileAsArrayBuffer(photo.uri);
  } catch {
    return { error: "We couldn't open that photo. Please add it again." };
  }
  const { error } = await supabase.storage
    .from(ITEM_PHOTOS_BUCKET)
    .upload(path, bytes, { upsert: false, contentType: "image/jpeg" });
  // Already there: an earlier try uploaded it and then lost the answer.
  if (error && !/already exists|duplicate/i.test(error.message)) return { error: friendlyError(error.message) };
  return { path };
}

/** Removes a photo the customer took off the order (only possible until it is attached). Best effort. */
export async function deleteItemPhoto(path: string): Promise<void> {
  if (PROTOTYPE_MODE) return proto.deleteItemPhoto(path);
  await supabase.storage.from(ITEM_PHOTOS_BUCKET).remove([path]);
}

/** Attaches the uploaded photos to the new errand (once; a retry with the same paths is fine). */
export async function attachItemPhotos(errandId: string, paths: string[]): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.attachItemPhotos(errandId, paths);
  const { error } = await supabase.rpc("customer_attach_item_photos", { p_errand_id: errandId, p_paths: paths });
  return error ? { error: friendlyError(error.message) } : {};
}

/** The errand's photos, in order. Empty when it has none or the caller may not see them. */
export async function fetchItemPhotos(errandId: string): Promise<{ paths?: string[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchItemPhotos(errandId);
  const { data, error } = await supabase
    .from("errand_item_photos")
    .select("path, position")
    .eq("errand_id", errandId)
    .order("position");
  if (error) return { error: friendlyError(error.message) };
  return { paths: ((data ?? []) as { path: string }[]).map((row) => row.path) };
}

const LINK_SECONDS = 60 * 60;
const links = new Map<string, { url: string; expiresAt: number }>();

/** A private link to one photo, reused until shortly before it expires. */
export async function itemPhotoUrl(path: string): Promise<{ url?: string; error?: string }> {
  if (PROTOTYPE_MODE) return { url: proto.itemPhotoPlaceholder("Item photo") };
  const known = links.get(path);
  if (known && known.expiresAt > Date.now()) return { url: known.url };
  const { data, error } = await supabase.storage.from(ITEM_PHOTOS_BUCKET).createSignedUrl(path, LINK_SECONDS);
  if (error || !data?.signedUrl) return { error: orderPhotoError(error?.message) };
  links.set(path, { url: data.signedUrl, expiresAt: Date.now() + (LINK_SECONDS - 300) * 1000 });
  return { url: data.signedUrl };
}
