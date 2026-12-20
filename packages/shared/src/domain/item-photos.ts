import { PHASE1_BOGO } from "../config/pilot-bogo";

/*
 * Photos of what to buy on a Pabili (F2.1, spec 2026-12-19-pabili-flow-v3 §1 step 1). Server:
 * 20251229090000_item_photos.sql (bucket `errand-item-photos`, `customer_attach_item_photos`).
 */

export const ITEM_PHOTOS_BUCKET = "errand-item-photos";

/** Whether another photo fits on this order. */
export function canAddItemPhoto(count: number): boolean {
  return count < PHASE1_BOGO.itemPhotosMax;
}

/**
 * Where an upload goes: the customer's own folder, since the errand doesn't exist yet while they are on step 1.
 * `fileId` is unique per photo (a random id), so a retried upload lands on the same path.
 */
export function itemPhotoPath(customerId: string, fileId: string): string {
  return `${customerId}/${fileId}.jpg`;
}

/** A photo can stand in for the typed list: the order needs one or the other. */
export function hasItemsToBuy(description: string, photoCount: number): boolean {
  return description.trim().length >= 3 || photoCount > 0;
}

/**
 * The description sent with the order. A photo-only order gets a short one, so the server's description rules
 * (and the rider's job card) stay as they are.
 */
export function orderDescription(description: string, photoCount: number): string {
  const text = description.trim();
  if (text.length >= 3 || photoCount === 0) return text;
  return photoCount === 1 ? "Items in the photo" : `Items in the ${photoCount} photos`;
}
