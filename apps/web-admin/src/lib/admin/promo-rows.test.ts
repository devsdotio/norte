import { describe, expect, it } from "vitest";

import { mapVoucherRow, type AdminVoucherDbRow, formatPeso, manilaDate, manilaMonth, parseRulesForm } from "./promo-rows";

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

describe("promo admin helpers", () => {
  it("shows pesos with centavos", () => {
    expect(formatPeso(2000)).toBe("₱20.00");
    expect(formatPeso(123456)).toBe("₱1,234.56");
    expect(formatPeso(0)).toBe("₱0.00");
  });

  it("gives the Manila date (the earliest a code can end)", () => {
    // 2026-12-21 17:00 UTC is already the 22nd in Manila.
    expect(manilaDate(new Date("2026-12-21T17:00:00Z"))).toBe("2026-12-22");
    expect(manilaDate(new Date("2026-12-21T15:00:00Z"))).toBe("2026-12-21");
  });

  it("gives this and next month's budget key in Manila time, across a year end", () => {
    expect(manilaMonth(0, new Date("2026-12-23T00:00:00Z"))).toBe("2026-12-01");
    expect(manilaMonth(1, new Date("2026-12-23T00:00:00Z"))).toBe("2027-01-01");
    // 17:00 UTC on the 31st is already January in Manila.
    expect(manilaMonth(0, new Date("2026-12-31T17:00:00Z"))).toBe("2027-01-01");
  });

  const form = {
    welcomeFacePhp: "20", welcomeCount: "2", welcomeDays: "30", comeBackFacePhp: "10", comeBackDays: "7",
    everyTenthCapPhp: "60", everyTenthDays: "30", minGoodsPhp: "50", pairDailyLimit: "2", promoTriesPerHour: "5",
    riderDailyCountedLimit: "6",
  };

  it("turns the rules form into the RPC's keys in centavos", () => {
    expect(parseRulesForm(form)).toEqual({
      rules: {
        welcome_face_centavos: 2000, welcome_count: 2, welcome_days: 30, come_back_face_centavos: 1000,
        come_back_days: 7, every_tenth_cap_centavos: 6000, every_tenth_days: 30, min_goods_centavos: 5000,
        pair_daily_limit: 2, promo_tries_per_hour: 5, rider_daily_counted_limit: 6,
      },
    });
  });

  it("refuses a blank, negative or out-of-range field with its name", () => {
    expect(parseRulesForm({ ...form, welcomeCount: "" }).error).toMatch(/Welcome vouchers/);
    expect(parseRulesForm({ ...form, comeBackFacePhp: "-1" }).error).toMatch(/Come-back amount/);
    expect(parseRulesForm({ ...form, promoTriesPerHour: "0" }).error).toMatch(/Wrong codes per hour/);
    expect(parseRulesForm({ ...form, riderDailyCountedLimit: "101" }).error).toMatch(/per rider/);
  });
});
