import { RideType, type RidePermitKind } from "@norte/shared";

import type { IconName } from "@/components/kit";
import type { RidePermitState, RideTypeStatus } from "@/lib/ride-permits";

export const RIDE_TYPES: readonly RideType[] = [RideType.Tricycle, RideType.Motorcycle];

export const RIDE_TYPE_LABEL: Record<RideType, string> = {
  tricycle: "Tricycle",
  motorcycle: "Motorcycle",
};

export const RIDE_TYPE_ICON: Record<RideType, IconName> = {
  tricycle: "car-outline",
  motorcycle: "bicycle-outline",
};

/** Part 1: drivers can get their papers ready, but nobody can book a ride yet. */
export const RIDES_NOT_OPEN = "Rides aren't open in your area yet";

export const PERMIT_ICON: Record<RidePermitKind, IconName> = {
  mtop: "document-text-outline",
  toda_membership: "people-outline",
  operator_authorization: "create-outline",
  ltfrb_registration: "document-text-outline",
  professional_license: "card-outline",
  vehicle_or: "receipt-outline",
  vehicle_cr: "document-text-outline",
  passenger_helmet: "shield-checkmark-outline",
  ppai_insurance: "shield-outline",
};

export function statusLabel(status: RideTypeStatus, formatDate: (d: string) => string | null): string {
  switch (status.state) {
    case "not_applied":
      return "Not applied";
    case "papers_needed":
      return "Papers needed";
    case "pending":
      return "Waiting for review";
    case "approved":
      return status.expiresOn ? `Approved — expires ${formatDate(status.expiresOn) ?? status.expiresOn}` : "Approved";
  }
}

export const PERMIT_STATE_PILL: Record<
  RidePermitState,
  { label: string; tone: "blue" | "muted" | "success" | "danger" | "warning" | "info" }
> = {
  missing: { label: "Take photo", tone: "blue" },
  rejected: { label: "Retake", tone: "danger" },
  expired: { label: "Expired", tone: "warning" },
  pending: { label: "In review", tone: "info" },
  approved: { label: "Approved", tone: "success" },
};
