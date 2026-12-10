import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { ErrandStatus, RequestKind } from "./enums";
import {
  PinKind,
  SELLER_PROOF_NOTE_MAX_CHARS,
  canAttachSellerProof,
  canReportWrongPin,
  customerNeedsPinReview,
  isPinKind,
  needsDropoffPhoto,
  pinLabel,
  reportablePins,
} from "./proof";

describe("wrong-pin reports (ADR-031)", () => {
  it("names the pin by errand kind", () => {
    expect(pinLabel(PinKind.Pickup, RequestKind.Pabili)).toBe("Store pin");
    expect(pinLabel(PinKind.Pickup, RequestKind.Padeliver)).toBe("Pickup pin");
    expect(pinLabel(PinKind.Dropoff, RequestKind.Pabili)).toBe("Drop-off pin");
  });

  it("offers only the drop-off when there is no store pin", () => {
    expect(reportablePins(RequestKind.Pabili, false)).toEqual([PinKind.Dropoff]);
    expect(reportablePins(RequestKind.Padeliver, true)).toEqual([PinKind.Pickup, PinKind.Dropoff]);
  });

  it("allows a report during any active step only", () => {
    expect(canReportWrongPin(ErrandStatus.Confirmed)).toBe(true);
    expect(canReportWrongPin(ErrandStatus.InTransit)).toBe(true);
    expect(canReportWrongPin(ErrandStatus.AwaitingConfirm)).toBe(false);
    expect(canReportWrongPin(ErrandStatus.Delivered)).toBe(false);
  });

  it("recognises pin values", () => {
    expect(isPinKind("pickup")).toBe(true);
    expect(isPinKind("store")).toBe(false);
  });

  it("flags a customer at the pilot threshold", () => {
    expect(PHASE1_BOGO.wrongPinFlagReports).toBe(2);
    expect(customerNeedsPinReview(1)).toBe(false);
    expect(customerNeedsPinReview(2)).toBe(true);
  });
});

describe("drop-off photo (ADR-031)", () => {
  it("is needed in transit until taken", () => {
    expect(needsDropoffPhoto(ErrandStatus.InTransit, false)).toBe(true);
    expect(needsDropoffPhoto(ErrandStatus.InTransit, true)).toBe(false);
    expect(needsDropoffPhoto(ErrandStatus.Purchasing, false)).toBe(false);
  });
});

describe("seller-paid proof (Padeliver, F3.4)", () => {
  it("is Padeliver only, until the rider picks up", () => {
    expect(canAttachSellerProof(RequestKind.Padeliver, ErrandStatus.AwaitingRider)).toBe(true);
    expect(canAttachSellerProof(RequestKind.Padeliver, ErrandStatus.Confirmed)).toBe(true);
    expect(canAttachSellerProof(RequestKind.Padeliver, ErrandStatus.PickingUp)).toBe(false);
    expect(canAttachSellerProof(RequestKind.Pabili, ErrandStatus.AwaitingRider)).toBe(false);
  });

  it("keeps the note short", () => {
    expect(SELLER_PROOF_NOTE_MAX_CHARS).toBe(200);
  });
});
