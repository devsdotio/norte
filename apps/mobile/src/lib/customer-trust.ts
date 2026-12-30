import { SettlementMode, type CustomerTrustSettings } from "@norte/shared";

import { pesoFromCentavos } from "../features/shared/money";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";

/** The two ways a Pabili customer can pay for the items (F2.4 partial). */
export type PabiliPaymentChoice = typeof SettlementMode.RiderFrontsCod | typeof SettlementMode.CustomerPaidSeller;

export type CustomerTrust = { settings: CustomerTrustSettings; deliveredCount: number };

/**
 * F1.2 — the new-customer limit settings and how many of the customer's own
 * errands were delivered. RLS lets a customer read `payment_settings` and
 * their own errands; `create_errand_v2` enforces the limit either way.
 */
export async function fetchCustomerTrust(customerId: string): Promise<CustomerTrust> {
  if (PROTOTYPE_MODE) return proto.fetchCustomerTrust();
  const [settings, delivered] = await Promise.all([
    supabase
      .from("payment_settings")
      .select("new_customer_goods_cap_centavos, new_customer_until_delivered")
      .eq("id", true)
      .single(),
    supabase
      .from("errands")
      .select("id", { count: "exact", head: true })
      .eq("customer_id", customerId)
      .eq("status", "delivered"),
  ]);
  if (settings.error || !settings.data) {
    throw new Error(friendlyError(settings.error?.message, "We couldn't load your order limit."));
  }
  if (delivered.error) {
    throw new Error(friendlyError(delivered.error.message, "We couldn't load your order limit."));
  }
  return {
    settings: {
      goodsCapCentavos: Number(settings.data.new_customer_goods_cap_centavos),
      untilDelivered: Number(settings.data.new_customer_until_delivered),
    },
    deliveredCount: delivered.count ?? 0,
  };
}

/** Over the limit: the customer pays the store. Said under the budget and again where they choose the store. */
export function newCustomerOverCapHint(s: CustomerTrustSettings): string {
  const errands = s.untilDelivered === 1 ? "errand" : `${s.untilDelivered} errands`;
  return `Over ${pesoFromCentavos(s.goodsCapCentavos)}, you pay the store yourself for your first ${errands}.`;
}

/** Shown under the budget while the limit applies; worded like the server's refusal. */
export function newCustomerCapHint(s: CustomerTrustSettings): string {
  const errands = s.untilDelivered === 1 ? "errand" : `${s.untilDelivered} errands`;
  return `Up to ${pesoFromCentavos(s.goodsCapCentavos)} with cash on delivery for your first ${errands}`;
}
