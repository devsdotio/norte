import { budgetRequestRow, type BudgetRequestRaw, type BudgetRequestRow } from "@/lib/admin/budget-request-row";
import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

/** F6.5 — budget requests still waiting while the rider shops, oldest first (the rider is standing in the store). */
export async function fetchPendingBudgetRequests(): Promise<BudgetRequestRow[]> {
  await assertAdmin();
  const { data, error } = await createServiceClient()
    .from("errand_budget_requests")
    .select(
      `
      id,
      errand_id,
      requested_goods_centavos,
      budget_goods_centavos,
      service_fee_centavos,
      note,
      created_at,
      rider:profiles!errand_budget_requests_rider_id_fkey ( display_name, phone ),
      customer:profiles!errand_budget_requests_customer_id_fkey ( display_name, phone ),
      errand:errands!errand_budget_requests_errand_id_fkey ( status )
    `,
    )
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) throw new Error(error.message);
  // A request left waiting when the receipt went in or the errand was cancelled can no longer be answered.
  return ((data ?? []) as unknown as (BudgetRequestRaw & { errand: { status: string } | { status: string }[] | null })[])
    .filter((row) => (Array.isArray(row.errand) ? row.errand[0] : row.errand)?.status === "purchasing")
    .map(budgetRequestRow);
}

/** Ops answers for a customer who called (`admin_answer_budget`; a reason of at least 10 characters). */
export async function answerBudgetRequest(requestId: string, approve: boolean, note: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_answer_budget", {
    p_admin_id: admin.userId,
    p_request_id: requestId,
    p_approve: approve,
    p_note: note.trim(),
  });
  if (error) throw new Error(error.message);
}
