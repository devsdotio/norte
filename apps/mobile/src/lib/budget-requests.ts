import {
  doorGoodsCentavos,
  doorSettlementDueCentavos,
  type RequestKind,
  type SettlementMode,
} from "@norte/shared";

import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";
import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/** F6.5 — a rider's request to spend more than the budget (`errand_budget_requests`, 20251218090000). */
export type BudgetRequestStatus = "pending" | "approved" | "declined" | "replaced";

export type BudgetRequest = {
  id: string;
  errandId: string;
  status: BudgetRequestStatus;
  requestedCentavos: number;
  budgetCentavos: number;
  /** The service fee the customer pays if the rider buys exactly this much. */
  serviceFeeCentavos: number;
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
};

export type BudgetRequestDbRow = {
  id: string;
  errand_id: string;
  status: string;
  requested_goods_centavos: number | string;
  budget_goods_centavos: number | string;
  service_fee_centavos: number | string;
  note: string | null;
  created_at: string;
  decided_at: string | null;
};

const COLUMNS =
  "id, errand_id, status, requested_goods_centavos, budget_goods_centavos, service_fee_centavos, note, created_at, decided_at";

export function mapBudgetRequest(row: BudgetRequestDbRow): BudgetRequest {
  return {
    id: row.id,
    errandId: row.errand_id,
    status: row.status as BudgetRequestStatus,
    requestedCentavos: Number(row.requested_goods_centavos),
    budgetCentavos: Number(row.budget_goods_centavos),
    serviceFeeCentavos: Number(row.service_fee_centavos),
    note: row.note,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

/** About what the customer pays at the door if they approve (no tip). `discountCentavos`: their voucher on the errand (F9.1). */
export function budgetDoorEstimateCentavos(
  errand: { kind: RequestKind; settlementMode: SettlementMode; deliveryFeeCentavos: number },
  request: BudgetRequest,
  discountCentavos = 0,
): number {
  return doorSettlementDueCentavos({
    goodsCentavos: doorGoodsCentavos({
      kind: errand.kind,
      settlementMode: errand.settlementMode,
      goodsCentavos: request.requestedCentavos,
    }),
    deliveryFeeCentavos: Math.max(0, errand.deliveryFeeCentavos - discountCentavos),
    serviceFeeCentavos: request.serviceFeeCentavos,
  });
}

/** What a screen needs from an errand's requests: the newest one, and the highest total approved so far. */
export type BudgetState = { latest: BudgetRequest | null; approvedCentavos: number | null };

/** `requests` newest first, as `fetchBudgetRequests` returns them. */
export function budgetState(requests: BudgetRequest[]): BudgetState {
  const approved = requests.filter((r) => r.status === "approved").map((r) => r.requestedCentavos);
  return { latest: requests[0] ?? null, approvedCentavos: approved.length ? Math.max(...approved) : null };
}

/** An errand's requests, newest first (at most five). Both the rider and the customer can read their own. */
export async function fetchBudgetRequests(errandId: string): Promise<{ requests: BudgetRequest[]; error?: string }> {
  if (PROTOTYPE_MODE) return { requests: proto.budgetRequestsFor(errandId) };
  const { data, error } = await supabase
    .from("errand_budget_requests")
    .select(COLUMNS)
    .eq("errand_id", errandId)
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) return { requests: [], error: friendlyError(error.message) };
  return { requests: ((data ?? []) as BudgetRequestDbRow[]).map(mapBudgetRequest) };
}

/** The rider asks the customer to approve a new goods total, while shopping. */
export async function requestBudget(input: {
  errandId: string;
  goodsCentavos: number;
  note?: string;
}): Promise<{ request?: BudgetRequest; error?: string }> {
  if (PROTOTYPE_MODE) return proto.requestBudget(input.errandId, input.goodsCentavos, input.note ?? null);
  const { data, error } = await supabase.rpc("rider_request_budget", {
    p_errand_id: input.errandId,
    p_goods_centavos: input.goodsCentavos,
    p_note: input.note?.trim() || null,
  });
  if (error) return { error: friendlyError(error.message) };
  return { request: mapBudgetRequest(data as BudgetRequestDbRow) };
}

/** The customer approves the new total, or keeps their budget. */
export async function answerBudget(
  requestId: string,
  approve: boolean,
): Promise<{ request?: BudgetRequest; error?: string }> {
  if (PROTOTYPE_MODE) return proto.answerBudget(requestId, approve);
  const { data, error } = await supabase.rpc("customer_answer_budget", {
    p_request_id: requestId,
    p_approve: approve,
  });
  if (error) return { error: friendlyError(error.message) };
  return { request: mapBudgetRequest(data as BudgetRequestDbRow) };
}
