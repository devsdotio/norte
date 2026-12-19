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
});
