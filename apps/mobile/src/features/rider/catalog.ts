import { ErrandStatus, KycStatus } from "@norte/shared";

export function kycLabelFor(status: KycStatus | undefined): string {
  switch (status) {
    case KycStatus.Approved:
      return "Verified";
    case KycStatus.Pending:
      return "Verification under review";
    case KycStatus.Resubmit:
      return "Some documents need a fix";
    case KycStatus.Rejected:
      return "Verification was rejected";
    case KycStatus.Suspended:
      return "Suspended — contact Norte support";
    default:
      return "Verification not submitted yet";
  }
}

export function formatLocationTime(iso: string | null): string {
  if (!iso) return "Not sent yet. Go online or tap Send now.";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
}

export function secondsLeft(iso: string | null, nowMs: number): number | null {
  if (!iso) return null;
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.round((at - nowMs) / 1000));
}

export function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export const ADVANCE_LABEL: Record<string, string> = {
  purchasing: "Start shopping",
  // Padeliver (F3.1): confirmed → picking_up → in_transit. Pabili reaches in_transit with the receipt.
  picking_up: "Head to pickup",
  in_transit: "Picked up. Head to customer",
  delivered: "Mark delivered",
};

export const STATUS_LABEL: Record<string, string> = {
  confirmed: "Confirmed",
  purchasing: "Shopping",
  picking_up: "Picking up",
  in_transit: "In transit",
};

export function jobSteps(kind: string): readonly string[] {
  return kind === "padeliver"
    ? ["Confirmed", "Picking up", "On the way", "Delivered"]
    : ["Confirmed", "Shopping", "On the way", "Delivered"];
}

export function jobStepFor(status: ErrandStatus): number {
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
