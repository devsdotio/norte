"use server";

import { assertAdmin } from "@/lib/admin/session";
import { revalidatePath } from "next/cache";
import { setRiderKycStatus } from "@/lib/admin/kyc";
import { KycStatus } from "@norte/shared";

export async function approveRiderKyc(profileId: string) {
  await assertAdmin();
  await setRiderKycStatus(profileId, KycStatus.Approved);
  revalidatePath("/kyc");
  revalidatePath("/");
}

export async function rejectRiderKyc(profileId: string) {
  await assertAdmin();
  await setRiderKycStatus(profileId, KycStatus.Rejected);
  revalidatePath("/kyc");
  revalidatePath("/");
}

/** Undo a mistaken reject — rider stays in queue for review. */
export async function revertRiderKyc(profileId: string) {
  await assertAdmin();
  await setRiderKycStatus(profileId, KycStatus.Pending);
  revalidatePath("/kyc");
  revalidatePath("/");
}