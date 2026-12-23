import { describe, expect, it } from "vitest";
import { ErrandStatus, RequestKind, SettlementMode } from "./enums";
import {
  ACTIVE_CANCELLABLE,
  canRiderAdvance,
  customerCancelPath,
  isErrandOpen,
  opsCanCancel,
  nextRiderStatus,
} from "./errand-transitions";

describe("canRiderAdvance", () => {
  it("allows Pabili confirmed → purchasing", () => {
    expect(
      canRiderAdvance(ErrandStatus.Confirmed, ErrandStatus.Purchasing, RequestKind.Pabili),
    ).toBe(true);
  });

  it("allows Padeliver confirmed → picking_up", () => {
    expect(
      canRiderAdvance(ErrandStatus.Confirmed, ErrandStatus.PickingUp, RequestKind.Padeliver),
    ).toBe(true);
  });

  it("rejects invalid jumps", () => {
    expect(
      canRiderAdvance(ErrandStatus.Confirmed, ErrandStatus.Delivered, RequestKind.Pabili),
    ).toBe(false);
  });

  it("keeps a rider-fronts-COD Pabili in shopping until the receipt (20260103090000)", () => {
    const step = [ErrandStatus.Purchasing, ErrandStatus.InTransit, RequestKind.Pabili] as const;
    expect(canRiderAdvance(...step, SettlementMode.RiderFrontsCod)).toBe(false);
    expect(canRiderAdvance(...step, SettlementMode.CustomerPaidSeller)).toBe(true);
  });

  it("lists cancellable active statuses", () => {
    expect(ACTIVE_CANCELLABLE).toContain(ErrandStatus.InTransit);
  });
});

describe("nextRiderStatus", () => {
  it("walks the Pabili path to delivered", () => {
    const shopping = nextRiderStatus(ErrandStatus.Confirmed, RequestKind.Pabili);
    expect(shopping).toBe(ErrandStatus.Purchasing);
    const transit = nextRiderStatus(ErrandStatus.Purchasing, RequestKind.Pabili);
    expect(transit).toBe(ErrandStatus.InTransit);
    expect(nextRiderStatus(ErrandStatus.InTransit, RequestKind.Pabili)).toBe(
      ErrandStatus.Delivered,
    );
  });

  it("starts Padeliver at picking_up", () => {
    expect(nextRiderStatus(ErrandStatus.Confirmed, RequestKind.Padeliver)).toBe(
      ErrandStatus.PickingUp,
    );
    expect(nextRiderStatus(ErrandStatus.PickingUp, RequestKind.Padeliver)).toBe(
      ErrandStatus.InTransit,
    );
  });

  it("returns null when the errand is finished or not started", () => {
    expect(nextRiderStatus(ErrandStatus.Delivered, RequestKind.Pabili)).toBeNull();
    expect(nextRiderStatus(ErrandStatus.Cancelled, RequestKind.Pabili)).toBeNull();
    expect(nextRiderStatus(ErrandStatus.AwaitingConfirm, RequestKind.Pabili)).toBeNull();
  });

  it("agrees with canRiderAdvance for every step it proposes", () => {
    const statuses = [
      ErrandStatus.Confirmed,
      ErrandStatus.Purchasing,
      ErrandStatus.PickingUp,
      ErrandStatus.InTransit,
    ];
    for (const kind of [RequestKind.Pabili, RequestKind.Padeliver]) {
      for (const from of statuses) {
        const next = nextRiderStatus(from, kind);
        if (next) {
          expect(canRiderAdvance(from, next, kind)).toBe(true);
        }
      }
    }
  });
});
describe("customerCancelPath (F5.6)", () => {
  it("cancels an errand with no confirmed rider through customer_cancel_errand", () => {
    expect(customerCancelPath(ErrandStatus.AwaitingRider)).toBe("unassigned");
    expect(customerCancelPath(ErrandStatus.AwaitingConfirm)).toBe("unassigned");
  });

  it("cancels a confirmed errand through cancel_active_errand", () => {
    expect(customerCancelPath(ErrandStatus.Confirmed)).toBe("confirmed");
  });

  it("refuses once the rider is buying, picking up or on the way", () => {
    for (const status of [
      ErrandStatus.Purchasing,
      ErrandStatus.PickingUp,
      ErrandStatus.InTransit,
      ErrandStatus.Delivered,
      ErrandStatus.Cancelled,
      ErrandStatus.Disputed,
    ]) {
      expect(customerCancelPath(status)).toBeNull();
    }
  });
});

describe("isErrandOpen", () => {
  it("is open from awaiting a rider until delivery", () => {
    expect(isErrandOpen(ErrandStatus.AwaitingRider)).toBe(true);
    expect(isErrandOpen(ErrandStatus.InTransit)).toBe(true);
  });

  it("is closed for drafts and finished errands", () => {
    expect(isErrandOpen(ErrandStatus.Draft)).toBe(false);
    expect(isErrandOpen(ErrandStatus.Delivered)).toBe(false);
    expect(isErrandOpen(ErrandStatus.Cancelled)).toBe(false);
    expect(isErrandOpen(ErrandStatus.Disputed)).toBe(false);
  });
});

describe("opsCanCancel", () => {
  it("covers exactly the statuses admin_cancel_errand accepts", () => {
    const open = Object.values(ErrandStatus).filter(opsCanCancel);
    expect(open).toEqual([
      ErrandStatus.AwaitingRider,
      ErrandStatus.AwaitingConfirm,
      ErrandStatus.Confirmed,
      ErrandStatus.Purchasing,
      ErrandStatus.PickingUp,
      ErrandStatus.InTransit,
    ]);
  });
});
