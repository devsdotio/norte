/** F6.5 — a pending budget request as the admin Errands page lists it (pure, so it is unit-tested). */
export type BudgetRequestRow = {
  id: string;
  errandId: string;
  requestedCentavos: number;
  budgetCentavos: number;
  serviceFeeCentavos: number;
  note: string | null;
  createdAt: string;
  riderName: string;
  riderPhone: string | null;
  customerName: string;
  customerPhone: string | null;
};

type ProfileJoin = { display_name: string | null; phone: string | null };

export type BudgetRequestRaw = {
  id: string;
  errand_id: string;
  requested_goods_centavos: number | string;
  budget_goods_centavos: number | string;
  service_fee_centavos: number | string;
  note: string | null;
  created_at: string;
  rider: ProfileJoin | ProfileJoin[] | null;
  customer: ProfileJoin | ProfileJoin[] | null;
};

function one(join: ProfileJoin | ProfileJoin[] | null): ProfileJoin | null {
  return Array.isArray(join) ? (join[0] ?? null) : join;
}

function nameOf(profile: ProfileJoin | null, fallback: string): string {
  return profile?.display_name?.trim() || profile?.phone?.trim() || fallback;
}

export function budgetRequestRow(raw: BudgetRequestRaw): BudgetRequestRow {
  const rider = one(raw.rider);
  const customer = one(raw.customer);
  return {
    id: raw.id,
    errandId: raw.errand_id,
    requestedCentavos: Number(raw.requested_goods_centavos),
    budgetCentavos: Number(raw.budget_goods_centavos),
    serviceFeeCentavos: Number(raw.service_fee_centavos),
    note: raw.note,
    createdAt: raw.created_at,
    riderName: nameOf(rider, "Rider"),
    riderPhone: rider?.phone ?? null,
    customerName: nameOf(customer, "Customer"),
    customerPhone: customer?.phone ?? null,
  };
}
