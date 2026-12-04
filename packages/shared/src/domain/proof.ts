import { PHASE1_BOGO } from "../config/pilot-bogo";
import { ErrandStatus, RequestKind } from "./enums";

/**
 * Proof of delivery and wrong-pin reports (ADR-031, F3.4).
 * Server: `job_proofs`, `job_pin_reports`, `rider_submit_dropoff_proof`,
 * `rider_report_wrong_pin`, `admin_review_pin_report` (20251204190000).
 */

/** Photo kinds in `job_proofs.kind`. Only drop-off is taken in Phase 1. */
export const ProofKind = {
  Pickup: "pickup",
  Dropoff: "dropoff",
} as const;
export type ProofKind = (typeof ProofKind)[keyof typeof ProofKind];

/** Which pin a rider says was wrong (`job_pin_reports.pin`). */
export const PinKind = {
  /** The store (Pabili) or the pickup point (Padeliver): `errands.pickup_location`. */
  Pickup: "pickup",
  Dropoff: "dropoff",
} as const;
export type PinKind = (typeof PinKind)[keyof typeof PinKind];

export function isPinKind(value: unknown): value is PinKind {
  return value === PinKind.Pickup || value === PinKind.Dropoff;
}

/** What the pin is called for this kind of errand. */
export function pinLabel(pin: PinKind, kind: RequestKind): string {
  if (pin === PinKind.Dropoff) return "Drop-off pin";
  return kind === RequestKind.Pabili ? "Store pin" : "Pickup pin";
}

/**
 * Pins a rider can report on this errand. A Pabili for "any nearby store"
 * has no store pin, so only the drop-off can be reported.
 */
export function reportablePins(kind: RequestKind, hasPickupPin: boolean): PinKind[] {
  return hasPickupPin ? [PinKind.Pickup, PinKind.Dropoff] : [PinKind.Dropoff];
}

/** Statuses where the rider can report a wrong pin (any active step). Mirrors the server. */
export const PIN_REPORT_STATUSES: readonly ErrandStatus[] = [
  ErrandStatus.Confirmed,
  ErrandStatus.Purchasing,
  ErrandStatus.PickingUp,
  ErrandStatus.InTransit,
];

export function canReportWrongPin(status: ErrandStatus): boolean {
  return PIN_REPORT_STATUSES.includes(status);
}

export const PIN_REPORT_NOTE_MAX_CHARS = 300;

/** The drop-off photo is taken while the errand is in transit, before settling. */
export function needsDropoffPhoto(status: ErrandStatus, hasDropoffPhoto: boolean): boolean {
  return status === ErrandStatus.InTransit && !hasDropoffPhoto;
}

/** Customers with this many wrong-pin reports (any errand) are flagged for ops review. */
export function customerNeedsPinReview(reportCount: number): boolean {
  return reportCount >= PHASE1_BOGO.wrongPinFlagReports;
}
