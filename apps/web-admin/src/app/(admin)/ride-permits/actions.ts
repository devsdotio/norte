"use server";

import { revalidatePath } from "next/cache";

import { reviewRidePermit, type ReviewRidePermitInput } from "@/lib/admin/rides";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
export type RidePermitActionResult = { error?: string };

/** F4.1 — approve (with the expiry checked) or reject with a reason; `reviewRidePermit` runs `assertAdmin` first. */
export async function reviewRidePermitAction(input: ReviewRidePermitInput): Promise<RidePermitActionResult> {
  try {
    await reviewRidePermit(input);
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    revalidatePath("/ride-permits");
  }
}
