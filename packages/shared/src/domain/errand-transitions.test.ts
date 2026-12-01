import { describe, expect, it } from "vitest";
import { ErrandStatus, RequestKind } from "./enums";
import {
  ACTIVE_CANCELLABLE,
  canRiderAdvance,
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