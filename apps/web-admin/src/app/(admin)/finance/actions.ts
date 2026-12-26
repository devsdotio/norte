"use server";

import { revalidatePath } from "next/cache";

import { addExpense, voidExpense } from "@/lib/admin/finance";
import { parseExpenseForm, type ExpenseForm } from "@/lib/admin/finance-rows";
import { friendlyAdminError } from "@/lib/friendly-error";

/** Returned, not thrown: production server actions hide thrown messages. */
async function run(action: () => Promise<void>): Promise<{ error?: string }> {
  try {
    await action();
    return {};
  } catch (e) {
    return { error: friendlyAdminError(e, "That didn't go through. Please try again.") };
  } finally {
    revalidatePath("/finance");
  }
}

// Each call below authenticates in the library (`assertAdmin`).

/** Validated again here: the form's check runs in the browser, which an admin's request can skip. */
export async function addExpenseAction(form: ExpenseForm): Promise<{ error?: string }> {
  const parsed = parseExpenseForm(form);
  if (!parsed.expense) return { error: parsed.error };
  const expense = parsed.expense;
  return run(() => addExpense(expense));
}

export async function voidExpenseAction(id: string, reason: string): Promise<{ error?: string }> {
  return run(() => voidExpense(id, reason));
}
