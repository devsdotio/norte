/**
 * Customer vouchers (F9.1, ADR-039). Mirrored in SQL (`voucher_discount`; the counted-delivery check `isCountedErrand` lives in the
 * `errands_voucher_lifecycle` trigger, `20260102090000`);
 * the server is the authority, the apps use this only to show numbers the server already chose.
 */

import { PHASE1_BOGO } from "../config/pilot-bogo";

export type VoucherKind = "welcome" | "come_back" | "every_tenth" | "promo_code";
export type VoucherStatus = "issued" | "reserved" | "spent" | "released" | "expired" | "void";

export interface UsableVoucher {
  id: string;
  kind: VoucherKind;
  /** Fixed discount, or the peso cap of a percent voucher. */
  faceCentavos: number;
  /** Holiday campaign vouchers only, 1..50. */
  percentOff?: number;
  expiresAt: string;
}

/**
 * Off the delivery fee only; never more than the face, or a share of the fee: the holiday percent (≤ 50%), else
 * PHASE1_BOGO.rewards.nonHolidayMaxPercentOff (40%, developer 2026-12-21).
 */
export function discountCentavos(feeCentavos: number, faceCentavos: number, percentOff?: number): number {
  if (percentOff !== undefined && (!Number.isInteger(percentOff) || percentOff < 1 || percentOff > 50)) {
    throw new RangeError("percentOff must be 1..50");
  }
  const share = percentOff ?? PHASE1_BOGO.rewards.nonHolidayMaxPercentOff;
  const byPercent = Math.floor((feeCentavos * share) / 100);
  return Math.max(0, Math.min(feeCentavos, faceCentavos, byPercent));
}

/** Biggest discount on this fee, then the one that expires first. */
export function pickBestVoucher(vouchers: UsableVoucher[], feeCentavos: number, now: Date): UsableVoucher | null {
  let best: UsableVoucher | null = null;
  let bestOff = -1;
  for (const v of vouchers) {
    if (new Date(v.expiresAt) <= now) continue;
    const off = discountCentavos(feeCentavos, v.faceCentavos, v.percentOff);
    if (off > bestOff || (off === bestOff && best && v.expiresAt < best.expiresAt)) {
      best = v;
      bestOff = off;
    }
  }
  return best;
}

/** The rider earns the full fee: cash at the door plus Norte's promo credit. */
export function riderSplit(feeCentavos: number, discount: number): { cashCentavos: number; creditCentavos: number } {
  return { cashCentavos: feeCentavos - discount, creditCentavos: discount };
}

export function isCountedErrand(
  e: {
    hasDropoffPhoto: boolean;
    kind: "pabili" | "padeliver";
    goodsCentavos: number;
    pairCountedToday: number;
    anySuspended: boolean;
    sameProfile: boolean;
    /** Counted deliveries this rider already made today (Asia/Manila). */
    riderCountedToday?: number;
  },
  rules: { minGoodsCentavos: number; pairDailyLimit: number; riderDailyLimit?: number },
): boolean {
  return (
    e.hasDropoffPhoto &&
    (e.kind === "padeliver" || e.goodsCentavos >= rules.minGoodsCentavos) &&
    e.pairCountedToday < rules.pairDailyLimit &&
    !e.anySuspended &&
    !e.sameProfile &&
    (rules.riderDailyLimit == null || (e.riderCountedToday ?? 0) < rules.riderDailyLimit)
  );
}

export function normalizePromoCode(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

/** No 0/O/1/I/L, so codes read off a Facebook post aren't mistyped. */
export const PROMO_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
