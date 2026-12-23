import { discountCentavos, type VoucherKind, type VoucherStatus } from "@norte/shared";

import { pesoFromCentavos } from "../features/shared/money";

/** Customer-facing words for vouchers (F9.1). Pure, so Vitest runs it without the app's aliases. */
const off = pesoFromCentavos;

export function voucherTitle(v: { kind: VoucherKind; faceCentavos: number; percentOff: number | null }): string {
  if (v.percentOff) return `Holiday promo · ${v.percentOff}% off, up to ${off(v.faceCentavos)}`;
  switch (v.kind) {
    case "welcome":
      return `Welcome promo · up to ${off(v.faceCentavos)} off`;
    case "come_back":
      return `Come-back promo · up to ${off(v.faceCentavos)} off`;
    case "every_tenth":
      return `10th order · 40% off, up to ${off(v.faceCentavos)}`;
    default:
      return `Promo code · up to ${off(v.faceCentavos)} off`;
  }
}

/** The fee line's label: "Welcome promo −₱20". */
const KIND_LABEL: Record<VoucherKind, string> = {
  welcome: "Welcome promo",
  come_back: "Come-back promo",
  every_tenth: "10th order",
  promo_code: "Promo code",
};

/** The fee line's label: "Welcome promo −₱20". "Voucher" when the kind didn't load or is new to this build. */
export function discountLabel(kind: VoucherKind | null): string {
  return (kind && KIND_LABEL[kind]) || "Voucher";
}

export type ErrandVoucherRow = {
  kind: VoucherKind;
  status: VoucherStatus;
  faceCentavos: number;
  percentOff: number | null;
  appliedCentavos: number | null;
};

/** The voucher on an errand and what it takes off the fee: as the server applied it, or would (`voucher_discount`). */
export function errandVoucherDiscount(
  rows: ErrandVoucherRow[],
  feeCentavos: number,
): { kind: VoucherKind; discountCentavos: number } | null {
  const v = rows.find((r) => r.status === "reserved" || r.status === "spent");
  if (!v) return null;
  const amount =
    v.status === "spent" && v.appliedCentavos != null
      ? v.appliedCentavos
      : discountCentavos(feeCentavos, v.faceCentavos, v.percentOff ?? undefined);
  return { kind: v.kind, discountCentavos: amount };
}

/** A job offer with a voucher: the rider earns the full fees, part in cash and part as credit from Norte. Null without one. */
export function riderSplitLabel(feesCentavos: number, voucherCentavos: number): string | null {
  const credit = Math.min(voucherCentavos, feesCentavos);
  return credit > 0 ? `${off(feesCentavos - credit)} cash + ${off(credit)} Norte credit` : null;
}

/** `expiresAt`: a usable voucher past its end reads "Expired" before the 15-minute sweep catches it. */
export function voucherStatusLabel(status: VoucherStatus, expiresAt?: string, now: Date = new Date()): string {
  if ((status === "issued" || status === "released") && expiresAt && new Date(expiresAt) <= now) return "Expired";
  return {
    issued: "Ready to use",
    reserved: "On your current order",
    spent: "Used",
    released: "Ready to use",
    expired: "Expired",
    void: "Cancelled by Norte",
  }[status];
}


/** What the welcome gift shows: the unused welcome vouchers as the server issued them (ops may change the amount). */
export function welcomeGift(
  vouchers: { kind: VoucherKind; status: VoucherStatus; faceCentavos: number; expiresAt: string }[],
): { count: number; faceCentavos: number; headline: string; detail: string } | null {
  const welcome = vouchers.filter((v) => v.kind === "welcome" && v.status === "issued");
  const first = welcome[0];
  if (!first) return null;
  const count = welcome.length;
  const face = off(first.faceCentavos);
  const until = new Date(first.expiresAt).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" });
  return {
    count,
    faceCentavos: first.faceCentavos,
    headline: count > 1 ? `${face} off × ${count}` : `${face} off`,
    detail: `Up to ${face} off the delivery fee on your next ${count > 1 ? `${count} orders` : "order"}. Use by ${until}.`,
  };
}
