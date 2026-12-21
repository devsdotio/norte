import { describe, expect, it } from "vitest";

import { mapVoucherRow, type AdminVoucherDbRow } from "./promo-rows";

const base: AdminVoucherDbRow = {
  id: "v1",
  customer_id: "c1",
  customer_name: "Ana",
  customer_phone: "639990000001",
  kind: "welcome",
  status: "issued",
  face_centavos: 2000,
  percent_off: null,
  applied_centavos: null,
  promo_code: null,
  errand_id: null,
  issued_at: "2026-12-21T00:00:00Z",
  expires_at: "2027-01-20T00:00:00Z",
  reserved_at: null,
  spent_at: null,
  released_at: null,
  voided_at: null,
  void_reason: null,
};

describe("mapVoucherRow", () => {
  it("lets ops void only an unused voucher", () => {
    expect(mapVoucherRow(base).canVoid).toBe(true);
    expect(mapVoucherRow({ ...base, status: "reserved", errand_id: "e1" }).canVoid).toBe(false);
    expect(mapVoucherRow({ ...base, status: "spent", applied_centavos: 2000 }).canVoid).toBe(false);
  });
  it("says what happened to it", () => {
    expect(mapVoucherRow({ ...base, status: "void", void_reason: "duplicate account" }).history).toBe(
      "Voided: duplicate account",
    );
    expect(mapVoucherRow({ ...base, released_at: "2026-12-22T00:00:00Z" }).history).toBe(
      "Given back after a cancelled order",
    );
    expect(mapVoucherRow({ ...base, status: "spent", applied_centavos: 1500 }).appliedCentavos).toBe(1500);
  });
  it("shows a customer without a name", () => {
    expect(mapVoucherRow({ ...base, customer_name: " " }).customerName).toBe("No name yet");
  });
});
