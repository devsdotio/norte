"use server";

import type { StoreCategory } from "@norte/shared";
import { revalidatePath } from "next/cache";

import { reviewStore, saveStore } from "@/lib/admin/stores";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
export type StoreActionResult = { error?: string };

async function run(action: () => Promise<void>): Promise<StoreActionResult> {
  try {
    await action();
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    revalidatePath("/stores");
  }
}

// Each call authenticates in the stores library (`assertAdmin`).

/** Add a store (listed at once) or edit one (F2.7). The server finds its zone from the pin. */
export async function saveStoreAction(input: {
  storeId: string | null;
  name: string;
  category: StoreCategory;
  pin: { lat: number; lng: number };
  note: string;
  hours: string;
}): Promise<StoreActionResult> {
  return run(() => saveStore(input));
}

/** List a customer's store, hide a store, or merge a duplicate into a listed one (its errands move with it). */
export async function reviewStoreAction(input: {
  storeId: string;
  action: "list" | "hide" | "merge";
  mergeInto: string | null;
}): Promise<StoreActionResult> {
  return run(() => reviewStore(input));
}
