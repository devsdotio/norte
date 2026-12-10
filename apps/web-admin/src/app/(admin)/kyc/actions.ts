"use server";

import { revalidatePath } from "next/cache";
import { releaseRiderClaims, reviewKycDocument, setRiderStatus } from "@/lib/admin/kyc";
import { KycStatus, type KycDocumentKind } from "@norte/shared";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
export type KycActionResult = { error?: string };

async function run(action: () => Promise<void>): Promise<KycActionResult> {
  try {
    await action();
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    revalidatePath("/kyc");
    revalidatePath("/");
    revalidatePath("/riders");
  }
}

// Every call below authenticates through the KYC library (`assertAdmin`).
// `submittedAt` is the submission on screen; a newer one makes the action fail.
export async function approveRiderKyc(
  profileId: string,
  submittedAt: string | null,
): Promise<KycActionResult> {
  return run(() => setRiderStatus(profileId, KycStatus.Approved, { submittedAt }));
}

export async function rejectRiderKyc(
  profileId: string,
  submittedAt: string | null,
  note: string,
): Promise<KycActionResult> {
  return run(() => setRiderStatus(profileId, KycStatus.Rejected, { submittedAt, note }));
}

/**
 * Return a pending application to the rider with what to change (F1.10) — e.g.
 * a required photo added after they submitted. They edit and submit again.
 */
export async function sendBackRiderKyc(
  profileId: string,
  submittedAt: string | null,
  note: string,
): Promise<KycActionResult> {
  return run(() => setRiderStatus(profileId, KycStatus.Resubmit, { submittedAt, note }));
}

/** Undo a mistaken reject — rider stays in queue for review. */
export async function revertRiderKyc(
  profileId: string,
  submittedAt: string | null,
): Promise<KycActionResult> {
  return run(() => setRiderStatus(profileId, KycStatus.Pending, { submittedAt }));
}

/** Stops a rider working (forces them offline). Needs a reason the rider sees. */
export async function suspendRiderAction(profileId: string, note: string): Promise<KycActionResult> {
  return run(() => setRiderStatus(profileId, KycStatus.Suspended, { note }));
}

/** Lets a suspended rider work again. */
export async function reinstateRiderAction(profileId: string): Promise<KycActionResult> {
  return run(() => setRiderStatus(profileId, KycStatus.Approved));
}

export async function releaseRiderClaimsAction(profileId: string): Promise<KycActionResult> {
  return run(() => releaseRiderClaims(profileId));
}

export async function reviewKycDocumentAction(input: {
  riderId: string;
  kind: KycDocumentKind;
  approve: boolean;
  note?: string | null;
  submittedAt: string | null;
}): Promise<KycActionResult> {
  return run(() => reviewKycDocument(input));
}
