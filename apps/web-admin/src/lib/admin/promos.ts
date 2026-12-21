import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

import { mapVoucherRow, type AdminVoucherDbRow, type AdminVoucherRow } from "./promo-rows";

/*
 * Promos (F9.1, ADR-039): budget, holiday campaigns, promo codes, voucher search and void. Every write goes through
 * an admin_* RPC with the signed-in admin's id (20260101120000); ops can't give a voucher to a named customer.
 */

export { mapVoucherRow, type AdminVoucherRow } from "./promo-rows";

export type PromoCodeRow = {
  id: string;
  code: string;
  faceCentavos: number;
  percentOff: number | null;
  campaignId: string | null;
  maxUses: number;
  usesCount: number;
  newCustomersOnly: boolean;
  startsAt: string;
  endsAt: string;
  disabledAt: string | null;
};

export type CampaignRow = { id: string; name: string; startsAt: string; endsAt: string; maxPercentOff: number };

export type RewardReport = {
  budget: { limit_centavos: number; committed_centavos: number; spent_centavos: number } | null;
  by_kind: { kind: string; issued: number; spent: number; spent_centavos: number }[];
  top_customers: { customer_id: string; display_name: string; vouchers: number }[];
  pairs_at_limit: { customer_id: string; rider_id: string; day: string; counted: number }[];
  shared_dropoffs: { errand_id: string; customers: number }[];
};

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export async function fetchRewardReport(month: string): Promise<RewardReport> {
  const admin = await assertAdmin();
  return check(
    await createServiceClient().rpc("admin_reward_report", { p_admin_id: admin.userId, p_month: month }),
  ) as RewardReport;
}

export async function fetchPromoCodes(): Promise<PromoCodeRow[]> {
  await assertAdmin();
  const data = check(
    await createServiceClient()
      .from("promo_codes")
      .select("id, code, face_centavos, percent_off, campaign_id, max_uses, uses_count, new_customers_only, starts_at, ends_at, disabled_at")
      .order("created_at", { ascending: false })
      .limit(100),
  );
  return (data ?? []).map((r) => ({
    id: r.id as string,
    code: r.code as string,
    faceCentavos: Number(r.face_centavos),
    percentOff: (r.percent_off as number | null) ?? null,
    campaignId: (r.campaign_id as string | null) ?? null,
    maxUses: r.max_uses as number,
    usesCount: r.uses_count as number,
    newCustomersOnly: r.new_customers_only as boolean,
    startsAt: r.starts_at as string,
    endsAt: r.ends_at as string,
    disabledAt: (r.disabled_at as string | null) ?? null,
  }));
}

export async function fetchCampaigns(): Promise<CampaignRow[]> {
  await assertAdmin();
  const data = check(
    await createServiceClient()
      .from("reward_campaigns")
      .select("id, name, starts_at, ends_at, max_percent_off")
      .order("starts_at", { ascending: false })
      .limit(50),
  );
  return (data ?? []).map((r) => ({
    id: r.id as string,
    name: r.name as string,
    startsAt: r.starts_at as string,
    endsAt: r.ends_at as string,
    maxPercentOff: r.max_percent_off as number,
  }));
}

export async function searchVouchers(query: string | null, status: string | null): Promise<AdminVoucherRow[]> {
  const admin = await assertAdmin();
  const data = check(
    await createServiceClient().rpc("admin_search_vouchers", {
      p_admin_id: admin.userId,
      p_query: query,
      p_status: status,
      p_limit: 50,
    }),
  );
  return ((data ?? []) as AdminVoucherDbRow[]).map(mapVoucherRow);
}

export async function setRewardBudget(month: string, limitCentavos: number): Promise<void> {
  const admin = await assertAdmin();
  check(
    await createServiceClient().rpc("admin_set_reward_budget", {
      p_admin_id: admin.userId,
      p_month: month,
      p_limit_centavos: limitCentavos,
    }),
  );
}

export async function createPromoCode(input: {
  faceCentavos: number;
  maxUses: number;
  newCustomersOnly: boolean;
  endsAt: string;
  voucherDays: number;
  campaignId: string | null;
  percentOff: number | null;
}): Promise<string> {
  const admin = await assertAdmin();
  const row = check(
    await createServiceClient().rpc("admin_create_promo_code", {
      p_admin_id: admin.userId,
      p_face_centavos: input.faceCentavos,
      p_max_uses: input.maxUses,
      p_new_customers_only: input.newCustomersOnly,
      p_starts: new Date().toISOString(),
      p_ends: input.endsAt,
      p_voucher_days: input.voucherDays,
      p_campaign_id: input.campaignId,
      p_percent_off: input.percentOff,
    }),
  ) as { code: string };
  return row.code;
}

export async function disablePromoCode(id: string): Promise<void> {
  const admin = await assertAdmin();
  check(await createServiceClient().rpc("admin_disable_promo_code", { p_admin_id: admin.userId, p_id: id }));
}

export async function voidVoucher(id: string, reason: string): Promise<void> {
  const admin = await assertAdmin();
  check(await createServiceClient().rpc("admin_void_voucher", { p_admin_id: admin.userId, p_id: id, p_reason: reason }));
}

export async function saveCampaign(input: {
  id: string | null;
  name: string;
  startsAt: string;
  endsAt: string;
  maxPercentOff: number;
}): Promise<void> {
  const admin = await assertAdmin();
  check(
    await createServiceClient().rpc("admin_upsert_campaign", {
      p_admin_id: admin.userId,
      p_id: input.id,
      p_name: input.name,
      p_starts: input.startsAt,
      p_ends: input.endsAt,
      p_max_percent_off: input.maxPercentOff,
    }),
  );
}
