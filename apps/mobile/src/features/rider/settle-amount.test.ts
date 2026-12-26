import { RequestKind, SettlementMode } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { settleAmount } from "./settle-amount";

const fees = { deliveryFeeCentavos: 6_000, serviceFeeCentavos: 1_000 };
const cod = { kind: RequestKind.Pabili, settlementMode: SettlementMode.RiderFrontsCod, ...fees };

describe("settleAmount", () => {
  it("adds the receipt goods to the fees on a rider-fronted Pabili", () => {
    expect(settleAmount({ ...cod, receiptTotal: 50_000 })).toEqual({ known: true, goodsCentavos: 50_000, dueCentavos: 57_000 });
  });

  it("never shows fees alone while the receipt is loading", () => {
    expect(settleAmount({ ...cod, receiptTotal: undefined })).toEqual({ known: false, reason: "loading" });
  });

  it("says the lookup failed instead of showing fees alone", () => {
    expect(settleAmount({ ...cod, receiptTotal: "error" })).toEqual({ known: false, reason: "error" });
  });

  it("needs no receipt when the customer paid the store", () => {
    const paid = { kind: RequestKind.Pabili, settlementMode: SettlementMode.CustomerPaidSeller, ...fees };
    expect(settleAmount({ ...paid, receiptTotal: undefined })).toEqual({ known: true, goodsCentavos: 0, dueCentavos: 7_000 });
    expect(settleAmount({ ...paid, receiptTotal: "error" })).toEqual({ known: true, goodsCentavos: 0, dueCentavos: 7_000 });
  });

  it("needs no receipt on a Padeliver", () => {
    const parcel = { kind: RequestKind.Padeliver, settlementMode: SettlementMode.RiderFrontsCod, deliveryFeeCentavos: 6_000, serviceFeeCentavos: 0 };
    expect(settleAmount({ ...parcel, receiptTotal: undefined })).toEqual({ known: true, goodsCentavos: 0, dueCentavos: 6_000 });
  });

  it("takes a customer's voucher off the delivery fee (F9.1: Norte credits it to the rider)", () => {
    expect(settleAmount({ ...cod, receiptTotal: 50_000, discountCentavos: 2_000 })).toEqual({
      known: true,
      goodsCentavos: 50_000,
      dueCentavos: 55_000,
    });
  });

  it("never takes more than the delivery fee off", () => {
    const parcel = { kind: RequestKind.Padeliver, settlementMode: SettlementMode.RiderFrontsCod, deliveryFeeCentavos: 1_500, serviceFeeCentavos: 0 };
    expect(settleAmount({ ...parcel, receiptTotal: undefined, discountCentavos: 2_000 })).toEqual({
      known: true,
      goodsCentavos: 0,
      dueCentavos: 0,
    });
  });

  it("never shows the full fee when the voucher lookup failed or is still loading", () => {
    const parcel = { kind: RequestKind.Padeliver, settlementMode: SettlementMode.RiderFrontsCod, deliveryFeeCentavos: 6_000, serviceFeeCentavos: 0 };
    expect(settleAmount({ ...parcel, receiptTotal: undefined, discountCentavos: "error" })).toEqual({ known: false, reason: "error" });
    expect(settleAmount({ ...parcel, receiptTotal: undefined, discountCentavos: "loading" })).toEqual({ known: false, reason: "loading" });
    expect(settleAmount({ ...cod, receiptTotal: 50_000, discountCentavos: "error" })).toEqual({ known: false, reason: "error" });
  });
});
