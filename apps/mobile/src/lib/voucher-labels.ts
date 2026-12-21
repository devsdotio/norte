import type { VoucherKind, VoucherStatus } from "@norte/shared";

import { pesoFromCentavos } from "../features/shared/money";

/** Customer-facing words for vouchers (F9.1). Pure, so Vitest runs it without the app's aliases. */
const off = pesoFromCentavos;

export function voucherTitle(v: { kind: VoucherKind; faceCentavos: number; percentOff: number | null }): string {
  if (v.percentOff) return `Holiday promo · ${v.percentOff}% off, up to ${off(v.faceCentavos)}`;
  switch (v.kind) {
    case "welcome":
      return `Welcome promo · ${off(v.faceCentavos)} off`;
    case "come_back":
      return `Come-back promo · ${off(v.faceCentavos)} off`;
    case "every_tenth":
      return `10th order · free delivery up to ${off(v.faceCentavos)}`;
    default:
      return `Promo code · ${off(v.faceCentavos)} off`;
  }
}

/** The fee line's label: "Welcome promo −₱20". */
export function discountLabel(kind: VoucherKind): string {
  return { welcome: "Welcome promo", come_back: "Come-back promo", every_tenth: "10th order", promo_code: "Promo code" }[kind];
}

export function voucherStatusLabel(status: VoucherStatus): string {
  return {
    issued: "Ready to use",
    reserved: "On your current order",
    spent: "Used",
    released: "Ready to use",
    expired: "Expired",
    void: "Cancelled by Norte",
  }[status];
}

