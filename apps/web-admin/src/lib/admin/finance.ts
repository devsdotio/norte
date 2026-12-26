import type { FinanceMonth } from "@norte/shared";

import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

import { mapFinanceMonth, type ExpenseInput, type ExpenseRow, type FinanceMonthDbRow } from "./finance-rows";
import { allRows, type PageResult } from "./paged";

/*
 * Finance (F7.8, ADR-060): monthly income, expenses and net, plus expenses typed in by admins. Every write goes through
 * an admin_* RPC with the signed-in admin's id (20260109090000).
 */

/** Months on the chart, ending at the chosen one; the last two are also compared under Growth. */
const MONTHS_SHOWN = 6;

type ExpenseDbRow = {
  id: string;
  spent_on: string;
  amount_centavos: number;
  category: ExpenseRow["category"];
  payee: string;
  note: string | null;
  voided_at: string | null;
  void_reason: string | null;
  added_by: { display_name: string | null } | null;
};

/** Oldest first; the last row is `month`. Up to 24 months. */
export async function fetchFinanceMonths(month: string, months = MONTHS_SHOWN): Promise<FinanceMonth[]> {
  const admin = await assertAdmin();
  const { data, error } = await createServiceClient().rpc("admin_finance_months", {
    p_admin_id: admin.userId,
    p_month: month,
    p_months: months,
  });
  if (error) throw new Error(error.message);
  return (data as FinanceMonthDbRow[]).map(mapFinanceMonth);
}

/** The month's typed-in expenses, newest first, voided ones included. */
export async function fetchExpenses(month: string): Promise<ExpenseRow[]> {
  await assertAdmin();
  const client = createServiceClient();
  const next = new Date(month);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const rows = await allRows<ExpenseDbRow>(
    (from, to) =>
      client
        .from("business_expenses")
        .select(
          "id, spent_on, amount_centavos, category, payee, note, voided_at, void_reason, " +
            "added_by:profiles!business_expenses_created_by_fkey(display_name)",
        )
        .gte("spent_on", month)
        .lt("spent_on", next.toISOString().slice(0, 10))
        .order("spent_on", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PromiseLike<PageResult<ExpenseDbRow>>,
  );
  return rows.map((r) => ({
    id: r.id,
    spentOn: r.spent_on,
    amountCentavos: Number(r.amount_centavos),
    category: r.category,
    payee: r.payee,
    note: r.note,
    addedBy: r.added_by?.display_name?.trim() || "Admin",
    voidedAt: r.voided_at,
    voidReason: r.void_reason,
  }));
}

export async function addExpense(input: ExpenseInput): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_add_expense", {
    p_admin_id: admin.userId,
    p_spent_on: input.spentOn,
    p_amount_centavos: input.amountCentavos,
    p_category: input.category,
    p_payee: input.payee,
    p_note: input.note,
  });
  if (error) throw new Error(error.message);
}

export async function voidExpense(id: string, reason: string): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_void_expense", {
    p_admin_id: admin.userId,
    p_expense_id: id,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
}
