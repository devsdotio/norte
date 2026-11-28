import { describe, expect, it } from "vitest";
import { ErrandStatus, RequestKind } from "./enums";
import { ACTIVE_CANCELLABLE, canRiderAdvance } from "./errand-transitions";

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