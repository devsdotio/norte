import { EXPENSE_CATEGORIES, type ExpenseCategory, type FinanceMonth } from "@norte/shared";

import { peso, pesoInputToCentavos } from "../../components/credit/money";

import { manilaDate, manilaMonth } from "./promo-rows";

/** Finance (F7.9) rows and form checks. Pure, so it is tested without a server. */

export const MONTHS_OFFERED = 24;
export const VOID_EXPENSE_MIN_CHARS = 10;

export type FinanceMonthDbRow = {
  month: string;
  commission_centavos: number | string;
  voucher_centavos: number | string;
  provider_fee_centavos: number | string;
  provider_fees_missing: number;
  adjustment_centavos: number | string;
  rider_credit_held_centavos: number | string;
  expenses: Partial<Record<ExpenseCategory, number | string>>;
  delivered: number;
  active_customers: number;
  new_customers: number;
  active_riders: number;
};

export type ExpenseForm = { spentOn: string; amountPhp: string; category: string; payee: string; note: string };

export type ExpenseInput = {
  spentOn: string;
  amountCentavos: number;
  category: ExpenseCategory;
  payee: string;
  note: string | null;
};

export type ExpenseRow = ExpenseInput & {
  id: string;
  addedBy: string;
  voidedAt: string | null;
  voidReason: string | null;
};

/** The months the picker offers, newest first, as YYYY-MM-01. */
export function monthOptions(now: Date = new Date()): string[] {
  return Array.from({ length: MONTHS_OFFERED }, (_, i) => manilaMonth(-i, now));
}

/** ?month=YYYY-MM → YYYY-MM-01; anything the picker doesn't offer is the current month. */
export function parseMonth(value: string | undefined, now: Date = new Date()): string {
  const options = monthOptions(now);
  return options.find((m) => m === `${value}-01`) ?? options[0]!;
}

/** "December 2026", or "Dec 2026" for tight places. */
export function monthLabel(month: string, length: "long" | "short" = "long"): string {
  return new Date(month).toLocaleDateString("en-PH", { month: length, year: "numeric", timeZone: "UTC" });
}

/** The minus goes before the peso sign: -₱100.00. */
export function signedPeso(centavos: number): string {
  return centavos < 0 ? `-${peso(-centavos)}` : peso(centavos);
}

/** Short peso amounts for a chart axis: ₱1.5K. */
export const axisPeso = (centavos: number) =>
  `${centavos < 0 ? "-" : ""}₱${Math.abs(centavos / 100).toLocaleString("en-PH", { notation: "compact", maximumFractionDigits: 1 })}`;

export function mapFinanceMonth(r: FinanceMonthDbRow): FinanceMonth {
  return {
    month: r.month,
    commissionCentavos: Number(r.commission_centavos),
    voucherCentavos: Number(r.voucher_centavos),
    providerFeeCentavos: Number(r.provider_fee_centavos),
    providerFeesMissing: r.provider_fees_missing,
    adjustmentCentavos: Number(r.adjustment_centavos),
    riderCreditHeldCentavos: Number(r.rider_credit_held_centavos),
    expenses: Object.fromEntries(Object.entries(r.expenses).map(([key, value]) => [key, Number(value)])),
    delivered: r.delivered,
    activeCustomers: r.active_customers,
    newCustomers: r.new_customers,
    activeRiders: r.active_riders,
  };
}

const isRealDate = (text: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && new Date(`${text}T00:00:00Z`).toJSON()?.slice(0, 10) === text;

/** The same limits as admin_add_expense (20260110090000). */
export function parseExpenseForm(
  form: ExpenseForm,
  now: Date = new Date(),
): { expense: ExpenseInput; error?: undefined } | { expense?: undefined; error: string } {
  const amountCentavos = pesoInputToCentavos(form.amountPhp);
  const category = EXPENSE_CATEGORIES.find((c) => c === form.category);
  const payee = form.payee.trim();
  const note = form.note.trim();
  if (!isRealDate(form.spentOn) || form.spentOn < "2020-01-01" || form.spentOn > manilaDate(now)) {
    return { error: "Pick a date from January 1, 2020 to today." };
  }
  if (!(amountCentavos >= 1 && amountCentavos <= 100_000_000)) {
    return { error: "Enter an amount above ₱0, up to ₱1,000,000." };
  }
  if (!category) return { error: "Pick a category." };
  if (payee.length < 1 || payee.length > 120) return { error: "Say who was paid, up to 120 characters." };
  if (note.length > 500) return { error: "Keep the note to 500 characters." };
  return { expense: { spentOn: form.spentOn, amountCentavos, category, payee, note: note || null } };
}
