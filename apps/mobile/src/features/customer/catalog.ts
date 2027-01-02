import { ErrandStatus, RequestKind } from "@norte/shared";

import type { IconName } from "@/components/kit";
import type { PabiliCategory } from "@/lib/errands";

export const CATEGORIES: { value: PabiliCategory; label: string; icon: IconName }[] = [
  { value: "food", label: "Food", icon: "fast-food-outline" },
  { value: "grocery", label: "Grocery", icon: "basket-outline" },
  { value: "pharmacy", label: "Pharmacy", icon: "medkit-outline" },
  { value: "other", label: "Other", icon: "pricetag-outline" },
];

export { TIER } from "@/features/shared/tiers";

/** Customer-facing progress of a Pabili errand. */
export const TRACK_STEPS = ["Rider", "Shopping", "On the way", "Delivered"] as const;

/** Padeliver has a pickup instead of shopping (F3.1). */
export const PADELIVER_TRACK_STEPS = ["Rider", "Picking up", "On the way", "Delivered"] as const;

export function trackStepsFor(kind: RequestKind): readonly string[] {
  return kind === RequestKind.Padeliver ? PADELIVER_TRACK_STEPS : TRACK_STEPS;
}

export function trackStepFor(status: ErrandStatus): number {
  switch (status) {
    case ErrandStatus.Purchasing:
    case ErrandStatus.PickingUp:
      return 1;
    case ErrandStatus.InTransit:
      return 2;
    case ErrandStatus.Delivered:
      return 3;
    default:
      return 0;
  }
}

export function statusLabel(status: ErrandStatus): string {
  switch (status) {
    case ErrandStatus.AwaitingRider:
      return "Pick a rider";
    case ErrandStatus.AwaitingConfirm:
      return "Waiting for the rider to confirm";
    case ErrandStatus.Confirmed:
      return "Rider confirmed";
    case ErrandStatus.Purchasing:
      return "Rider is shopping";
    case ErrandStatus.PickingUp:
      return "Rider is picking up";
    case ErrandStatus.InTransit:
      return "On the way to you";
    case ErrandStatus.Delivered:
      return "Delivered";
    case ErrandStatus.Cancelled:
      return "Cancelled";
    case ErrandStatus.Disputed:
      return "Disputed";
    default:
      return status;
  }
}

export { peso } from "@/features/shared/money";
