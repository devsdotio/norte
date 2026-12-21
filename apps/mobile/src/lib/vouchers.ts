import type { VoucherKind, VoucherStatus } from "@norte/shared";

import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";

export { discountLabel, voucherStatusLabel, voucherTitle } from "./voucher-labels";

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

/** After the Name step. Once per phone on the server; a repeat call gives 0. Never blocks sign-up. */
export async function claimWelcome(): Promise<number> {
  if (PROTOTYPE_MODE) return proto.claimWelcome();
  const { data, error } = await supabase.rpc("customer_claim_welcome");
  return error ? 0 : Number(data ?? 0);
}

/** Server refusals ("You already used this code") come back as `error`, shown as written. */
export async function applyPromoCode(code: string): Promise<{ error?: string }> {
  if (PROTOTYPE_MODE) return proto.applyPromoCode(code);
  const { data, error } = await supabase.rpc("customer_apply_promo_code", { p_code: code });
  if (error) return { error: friendlyError(error.message, "Couldn't check that code. Try again.") };
  const row = (Array.isArray(data) ? data[0] : data) as { error: string | null } | undefined;
  return row?.error ? { error: row.error } : {};
}

/** Rider side: the customer's voucher on this job (0 if none). Norte adds it to the rider's credit at delivery. */
export async function fetchRiderErrandDiscount(errandId: string): Promise<number> {
  if (PROTOTYPE_MODE) return 0;
  const { data, error } = await supabase.rpc("rider_errand_discount", { p_errand_id: errandId });
  return error ? 0 : Number(data ?? 0);
}
