import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PHASE1_BOGO } from "../config/pilot-bogo";
import { creditEntryLabel, isCreditEntry } from "./credit";
import {
  discountCentavos,
  isCountedErrand,
  normalizePromoCode,
  pickBestVoucher,
  PROMO_CODE_ALPHABET,
  riderSplit,
  type UsableVoucher,
} from "./vouchers";

const NOW = new Date("2026-12-21T08:00:00Z");
const v = (id: string, faceCentavos: number, expiresAt = "2026-12-31T00:00:00Z", percentOff?: number): UsableVoucher => ({
  id,
  kind: "welcome",
  faceCentavos,
  expiresAt,
  ...(percentOff ? { percentOff } : {}),
});

describe("discountCentavos", () => {
  it("caps a non-holiday voucher at 40% of the fee (developer, 2026-12-21)", () => {
    expect(discountCentavos(1500, 2000)).toBe(600);
    expect(discountCentavos(5501, 6000)).toBe(2200);
  });
  it("is the face value when the fee is larger", () => {
    expect(discountCentavos(5500, 2000)).toBe(2000);
  });
  it("is zero on a zero fee", () => {
    expect(discountCentavos(0, 2000)).toBe(0);
  });
  it("applies a holiday percent, capped by face", () => {
    expect(discountCentavos(5500, 6000, 50)).toBe(2750);
    expect(discountCentavos(5500, 2000, 50)).toBe(2000);
  });
  it("rounds a percent discount down to the centavo", () => {
    expect(discountCentavos(5501, 6000, 50)).toBe(2750);
  });
  it("refuses a percent above 50 or below 1", () => {
    expect(() => discountCentavos(5500, 2000, 51)).toThrow();
    expect(() => discountCentavos(5500, 2000, 0)).toThrow();
  });
});

describe("pickBestVoucher", () => {
  it("returns null with nothing usable", () => {
    expect(pickBestVoucher([], 5500, NOW)).toBeNull();
    expect(pickBestVoucher([v("old", 2000, "2026-12-21T08:00:00Z")], 5500, NOW)).toBeNull();
  });
  it("prefers the bigger discount", () => {
    expect(pickBestVoucher([v("ten", 1000), v("twenty", 2000)], 5500, NOW)?.id).toBe("twenty");
  });
  it("compares the discount on this fee, not face value", () => {
    // 50% of ₱30 = ₱15 beats a flat ₱10, but loses to a flat ₱20
    expect(pickBestVoucher([v("flat10", 1000), v("half", 6000, undefined, 50)], 3000, NOW)?.id).toBe("half");
    // On ₱60: a flat ₱20 (under the 40% cap) beats 50% capped at ₱15
    expect(pickBestVoucher([v("flat20", 2000), v("half", 1500, undefined, 50)], 6000, NOW)?.id).toBe("flat20");
  });
  it("breaks ties by the earlier expiry", () => {
    const late = v("late", 2000, "2027-01-30T00:00:00Z");
    const soon = v("soon", 2000, "2026-12-25T00:00:00Z");
    expect(pickBestVoucher([late, soon], 5500, NOW)?.id).toBe("soon");
  });
});

describe("riderSplit", () => {
  it("splits the full fee into cash and Norte credit", () => {
    expect(riderSplit(5500, 2000)).toEqual({ cashCentavos: 3500, creditCentavos: 2000 });
  });
});

describe("isCountedErrand", () => {
  const rules = { minGoodsCentavos: 5000, pairDailyLimit: 2 };
  const ok = {
    hasDropoffPhoto: true,
    kind: "pabili" as const,
    goodsCentavos: 5000,
    pairCountedToday: 1,
    anySuspended: false,
    sameProfile: false,
  };
  it("counts an errand that passes every rule", () => {
    expect(isCountedErrand(ok, rules)).toBe(true);
  });
  it("needs a drop-off photo", () => {
    expect(isCountedErrand({ ...ok, hasDropoffPhoto: false }, rules)).toBe(false);
  });
  it("needs Pabili goods at the minimum", () => {
    expect(isCountedErrand({ ...ok, goodsCentavos: 4999 }, rules)).toBe(false);
  });
  it("counts Padeliver by fee only", () => {
    expect(isCountedErrand({ ...ok, kind: "padeliver", goodsCentavos: 0 }, rules)).toBe(true);
  });
  it("stops at the rider's daily limit (come-back farming through one rider)", () => {
    const capped = { ...rules, riderDailyLimit: PHASE1_BOGO.rewards.riderDailyCountedLimit };
    expect(isCountedErrand({ ...ok, riderCountedToday: 5 }, capped)).toBe(true);
    expect(isCountedErrand({ ...ok, riderCountedToday: 6 }, capped)).toBe(false);
  });
  it("stops at the pair's daily limit", () => {
    expect(isCountedErrand({ ...ok, pairCountedToday: 2 }, rules)).toBe(false);
  });
  it("never counts with a suspended account", () => {
    expect(isCountedErrand({ ...ok, anySuspended: true }, rules)).toBe(false);
  });
  it("never counts an errand a person delivered to themselves", () => {
    expect(isCountedErrand({ ...ok, sameProfile: true }, rules)).toBe(false);
  });
});

describe("normalizePromoCode", () => {
  it("trims, uppercases and drops spaces and dashes", () => {
    expect(normalizePromoCode(" bogo-2026 ")).toBe("BOGO2026");
    expect(normalizePromoCode("ab cd")).toBe("ABCD");
  });
  it("uses an alphabet without look-alike characters", () => {
    for (const c of "01OIL") expect(PROMO_CODE_ALPHABET).not.toContain(c);
  });
});

describe("pilot reward defaults (ADR-039)", () => {
  it("match the spec", () => {
    expect(PHASE1_BOGO.rewards).toEqual({
      welcomeFaceCentavos: 2000,
      welcomeCount: 2,
      welcomeDays: 30,
      comeBackFaceCentavos: 1000,
      comeBackDays: 7,
      everyTenthCapCentavos: 6000,
      everyTenthDays: 30,
      minGoodsCentavos: 5000,
      pairDailyLimit: 2,
      riderDailyCountedLimit: 6,
      maxPercentOff: 50,
      nonHolidayMaxPercentOff: 40,
      promoTriesPerHour: 5,
    });
  });
});

describe("non-holiday cap matches the SQL (ADR-039, 2026-12-21)", () => {
  it("voucher_discount uses the same 40%", () => {
    const sql = readFileSync(
      new URL("../../../../supabase/migrations/20260101090000_customer_vouchers_schema.sql", import.meta.url),
      "utf8",
    );
    expect(sql).toContain(`(p_fee * ${PHASE1_BOGO.rewards.nonHolidayMaxPercentOff}) / 100`);
  });
});

describe("rider promo credit entry (ADR-039)", () => {
  it("is a known ledger entry with a label the rider understands", () => {
    expect(isCreditEntry("promo")).toBe(true);
    expect(creditEntryLabel.promo).toBe("Customer voucher, paid by Norte");
  });
});
