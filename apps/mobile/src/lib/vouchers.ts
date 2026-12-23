import type { VoucherKind, VoucherStatus } from "@norte/shared";

import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";

import type { ErrandVoucherRow } from "./voucher-labels";

export {
  discountLabel,
  errandVoucherDiscount,
  riderSplitLabel,
  voucherStatusLabel,
  voucherTitle,
  welcomeGift,
  type ErrandVoucherRow,
} from "./voucher-labels";

/*
 * Customer vouchers (F9.1, ADR-039). Server: 20260101090000…120000. The app only reads its own vouchers and sends a
 * promo code; the server picks the voucher for a quote, reserves it on the order and works out every peso.
 */

export type MyVoucher = {
  id: string;
  kind: VoucherKind;
  status: VoucherStatus;
  faceCentavos: number;
  percentOff: number | null;
  appliedCentavos: number | null;
  expiresAt: string;
  errandId: string | null;
};

type VoucherDbRow = {
  id: string;
  kind: VoucherKind;
  status: VoucherStatus;
  face_centavos: number;
  percent_off: number | null;
  applied_centavos: number | null;
  expires_at: string;
  errand_id: string | null;
};

export async function fetchMyVouchers(): Promise<{ vouchers?: MyVoucher[]; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchMyVouchers();
  const { data, error } = await supabase
    .from("customer_vouchers")
    .select("id, kind, status, face_centavos, percent_off, applied_centavos, expires_at, errand_id")
    .order("issued_at", { ascending: false })
    .limit(30);
  if (error) return { error: friendlyError(error.message, "We couldn't load your vouchers. Try again.") };
  return {
    vouchers: ((data ?? []) as VoucherDbRow[]).map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.status,
      faceCentavos: Number(r.face_centavos),
      percentOff: r.percent_off,
      appliedCentavos: r.applied_centavos == null ? null : Number(r.applied_centavos),
      expiresAt: r.expires_at,
      errandId: r.errand_id,
    })),
  };
}

/** The customer's voucher on this errand (reserved or spent); null when none, undefined when the read failed. */
export async function fetchErrandVoucher(errandId: string): Promise<ErrandVoucherRow | null | undefined> {
  if (PROTOTYPE_MODE) {
    const mine = await proto.fetchMyVouchers();
    return (mine.vouchers ?? []).find((v) => v.errandId === errandId && (v.status === "reserved" || v.status === "spent")) ?? null;
  }
  const { data, error } = await supabase
    .from("customer_vouchers")
    .select("kind, status, face_centavos, percent_off, applied_centavos")
    .eq("errand_id", errandId)
    .in("status", ["reserved", "spent"])
    .limit(1);
  if (error) return undefined;
  const r = ((data ?? []) as VoucherDbRow[])[0];
  return r
    ? {
        kind: r.kind,
        status: r.status,
        faceCentavos: Number(r.face_centavos),
        percentOff: r.percent_off,
        appliedCentavos: r.applied_centavos == null ? null : Number(r.applied_centavos),
      }
    : null;
}

let giftPending = false;

/** After the Name step and on app open. Once per phone on the server; a repeat call gives 0. Never blocks sign-up. */
export async function claimWelcome(): Promise<number> {
  const n = PROTOTYPE_MODE ? await proto.claimWelcome() : await claimWelcomeOnServer();
  if (n > 0) giftPending = true;
  return n;
}

async function claimWelcomeOnServer(): Promise<number> {
  const { data, error } = await supabase.rpc("customer_claim_welcome");
  return error ? 0 : Number(data ?? 0);
}

/** True once after a claim gave vouchers: the gift box plays for it, then never again this session. */
export function takeWelcomeGift(): boolean {
  const pending = giftPending;
  giftPending = false;
  return pending;
}

/** Server refusals ("You already used this code") come back as `error`, shown as written. */
export async function applyPromoCode(code: string): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.applyPromoCode(code);
  const { data, error } = await supabase.rpc("customer_apply_promo_code", { p_code: code });
  if (error) return { error: friendlyError(error.message, "Couldn't check that code. Try again.") };
  const row = (Array.isArray(data) ? data[0] : data) as { error: string | null } | undefined;
  return row?.error ? { error: row.error } : {};
}

/**
 * Rider side: the customer's voucher on this job (0 if none). Norte adds it to the rider's credit at delivery.
 * A failed read is "error", never 0: 0 would have the rider collect the full fee.
 */
export async function fetchRiderErrandDiscount(errandId: string): Promise<number | "error"> {
  if (PROTOTYPE_MODE) return 0;
  const { data, error } = await supabase.rpc("rider_errand_discount", { p_errand_id: errandId });
  return error ? "error" : Number(data ?? 0);
}
