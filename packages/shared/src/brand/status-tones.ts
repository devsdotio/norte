/**
 * Which `uiTone` each status shows in, on every portal — so "Disputed" or
 * "Suspended" looks the same in the admin tables and in the apps.
 */
import { ErrandStatus, KycStatus } from "../domain/enums";
import { KycDocumentReviewStatus } from "../domain/kyc";
import type { UiTone } from "./design-tokens";

export const errandStatusTone: Record<ErrandStatus, UiTone> = {
  [ErrandStatus.Draft]: "neutral",
  [ErrandStatus.AwaitingRider]: "warning",
  [ErrandStatus.AwaitingConfirm]: "warning",
  [ErrandStatus.Confirmed]: "info",
  [ErrandStatus.Purchasing]: "info",
  [ErrandStatus.PickingUp]: "info",
  [ErrandStatus.InTransit]: "accent",
  [ErrandStatus.Delivered]: "success",
  [ErrandStatus.Cancelled]: "neutral",
  [ErrandStatus.Disputed]: "danger",
};

export const errandStatusLabel: Record<ErrandStatus, string> = {
  [ErrandStatus.Draft]: "Draft",
  [ErrandStatus.AwaitingRider]: "Awaiting rider",
  [ErrandStatus.AwaitingConfirm]: "Awaiting confirm",
  [ErrandStatus.Confirmed]: "Confirmed",
  [ErrandStatus.Purchasing]: "Purchasing",
  [ErrandStatus.PickingUp]: "Picking up",
  [ErrandStatus.InTransit]: "In transit",
  [ErrandStatus.Delivered]: "Delivered",
  [ErrandStatus.Cancelled]: "Cancelled",
  [ErrandStatus.Disputed]: "Disputed",
};

/** Pending = waiting on ops; resubmit = waiting on the rider. */
export const kycStatusTone: Record<KycStatus, UiTone> = {
  [KycStatus.Draft]: "neutral",
  [KycStatus.Pending]: "warning",
  [KycStatus.Resubmit]: "accent",
  [KycStatus.Approved]: "success",
  [KycStatus.Rejected]: "danger",
  [KycStatus.Suspended]: "danger",
};

export const kycDocumentTone: Record<KycDocumentReviewStatus, UiTone> = {
  [KycDocumentReviewStatus.Pending]: "neutral",
  [KycDocumentReviewStatus.Approved]: "success",
  [KycDocumentReviewStatus.Rejected]: "danger",
};

/** Tone for a status string from the database, with a safe fallback. */
export function toneFor<T extends string>(map: Record<T, UiTone>, status: string): UiTone {
  return (map as Record<string, UiTone>)[status] ?? "neutral";
}
