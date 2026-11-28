import { ErrandStatus, RequestKind } from "./enums";

const TERMINAL: ReadonlySet<ErrandStatus> = new Set([
  ErrandStatus.Delivered,
  ErrandStatus.Cancelled,
  ErrandStatus.Disputed,
]);

/** Client-side guard; server enforces via `rider_advance_errand`. */
export function canRiderAdvance(
  from: ErrandStatus,
  to: ErrandStatus,
  kind: RequestKind,
): boolean {
  if (TERMINAL.has(from)) return false;

  if (from === ErrandStatus.Confirmed && to === ErrandStatus.Purchasing) {
    return kind === RequestKind.Pabili;
  }
  if (from === ErrandStatus.Confirmed && to === ErrandStatus.PickingUp) {
    return kind === RequestKind.Padeliver;
  }
  if (from === ErrandStatus.Purchasing && to === ErrandStatus.InTransit) return true;
  if (from === ErrandStatus.PickingUp && to === ErrandStatus.InTransit) return true;
  if (from === ErrandStatus.InTransit && to === ErrandStatus.Delivered) return true;

  return false;
}

export const ACTIVE_CANCELLABLE: readonly ErrandStatus[] = [
  ErrandStatus.Confirmed,
  ErrandStatus.Purchasing,
  ErrandStatus.PickingUp,
  ErrandStatus.InTransit,
];