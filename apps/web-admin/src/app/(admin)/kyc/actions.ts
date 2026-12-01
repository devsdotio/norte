"use server";

import { revalidatePath } from "next/cache";
import { approveRiderKycFor, reviewKycDocument, setRiderKycStatus } from "@/lib/admin/kyc";
import {
  KycDocumentReviewStatus,
  KycStatus,
  type KycDocumentKind,
} from "@norte/shared";

function revalidateKycViews() {
  revalidatePath("/kyc");
  revalidatePath("/");
  revalidatePath("/riders");
}

// Every call below authenticates through the KYC library (`assertAdmin`).
export async function approveRiderKyc(profileId: string) {
  await approveRiderKycFor(profileId);
  revalidateKycViews();
}

export async function rejectRiderKyc(profileId: string) {
  await setRiderKycStatus(profileId, KycStatus.Rejected);
  revalidateKycViews();
}

/** Undo a mistaken reject — rider stays in queue for review. */
export async function revertRiderKyc(profileId: string) {
  await setRiderKycStatus(profileId, KycStatus.Pending);
  revalidateKycViews();
}

export async function reviewKycDocumentAction(input: {
  riderId: string;
  kind: KycDocumentKind;
  status: KycDocumentReviewStatus;
  note?: string | null;
}) {
  await reviewKycDocument(input);
  revalidateKycViews();
}
