import { ErrandStatus, RequestKind, SettlementMode } from "./enums";

const TERMINAL: ReadonlySet<ErrandStatus> = new Set([
  ErrandStatus.Delivered,
  ErrandStatus.Cancelled,
  ErrandStatus.Disputed,
]);

/**
 * Client-side guard; server enforces via `rider_advance_errand`. With `settlementMode`, a rider-fronts-COD Pabili
 * can't go from shopping to on the way by itself: `rider_submit_receipt` moves it (20260103093000).
 */
export function canRiderAdvance(
  from: ErrandStatus,
  to: ErrandStatus,
  kind: RequestKind,
  settlementMode?: SettlementMode,
): boolean {
  if (TERMINAL.has(from)) return false;

  if (from === ErrandStatus.Confirmed && to === ErrandStatus.Purchasing) {
    return kind === RequestKind.Pabili;
  }
  if (from === ErrandStatus.Confirmed && to === ErrandStatus.PickingUp) {
    return kind === RequestKind.Padeliver;
  }
  if (from === ErrandStatus.Purchasing && to === ErrandStatus.InTransit) {
    return !(kind === RequestKind.Pabili && settlementMode === SettlementMode.RiderFrontsCod);
  }
  if (from === ErrandStatus.PickingUp && to === ErrandStatus.InTransit) return true;
  if (from === ErrandStatus.InTransit && to === ErrandStatus.Delivered) return true;

  return false;
}

/**
 * The single status a rider may move to next, or null when nothing is left.
 * Mirrors the lifecycle of `public.rider_advance_errand`; on a rider-fronts-COD Pabili the purchasing → in_transit
 * step is taken by `rider_submit_receipt`, not by advancing (see `canRiderAdvance`).
 */
export function nextRiderStatus(
  from: ErrandStatus,
  kind: RequestKind,
): ErrandStatus | null {
  switch (from) {
    case ErrandStatus.Confirmed:
      return kind === RequestKind.Pabili ? ErrandStatus.Purchasing : ErrandStatus.PickingUp;
    case ErrandStatus.Purchasing:
    case ErrandStatus.PickingUp:
      return ErrandStatus.InTransit;
    case ErrandStatus.InTransit:
      return ErrandStatus.Delivered;
    default:
      return null;
  }
}

/**
 * Active statuses an accepted errand can still be cancelled from: by ops (`admin_cancel_errand`). Riders can't cancel
 * (20251222090000): they give the job back before buying or picking up (`riderReleasable`), and ask ops after that.
 * Customers: see `customerCancelPath`.
 */
export const ACTIVE_CANCELLABLE: readonly ErrandStatus[] = [
  ErrandStatus.Confirmed,
  ErrandStatus.Purchasing,
  ErrandStatus.PickingUp,
  ErrandStatus.InTransit,
];
/**
 * Which server call a customer cancel uses, or null when the customer can't
 * cancel any more (F5.6). Only before the rider starts buying or picking up:
 * after that the rider may have spent their own cash, so ops handles it.
 * - `unassigned` → `customer_cancel_errand` (no rider yet, or waiting for confirm)
 * - `confirmed` → `cancel_active_errand` (rider accepted; releases their float)
 */
export type CustomerCancelPath = "unassigned" | "confirmed";

export function customerCancelPath(status: ErrandStatus): CustomerCancelPath | null {
  switch (status) {
    case ErrandStatus.AwaitingRider:
    case ErrandStatus.AwaitingConfirm:
      return "unassigned";
    case ErrandStatus.Confirmed:
      return "confirmed";
    default:
      return null;
  }
}

/** Still in progress: created and not yet delivered, cancelled or disputed. */
export function isErrandOpen(status: ErrandStatus): boolean {
  return status !== ErrandStatus.Draft && !TERMINAL.has(status);
}

/**
 * Ops may cancel any open errand (`admin_cancel_errand`, F7.4) — the way out when a
 * rider goes silent after the customer can no longer cancel. A reason is required.
 */
export const opsCanCancel = isErrandOpen;

/** Shortest reason `admin_cancel_errand` accepts (trimmed); 500 is the most. */
export const OPS_CANCEL_NOTE_MIN_CHARS = 10;
export const OPS_CANCEL_NOTE_MAX_CHARS = 500;
