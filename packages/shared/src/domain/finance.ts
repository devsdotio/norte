/**
 * Admin finance (F7.9, ADR-063): what counts as income, expense and net for a month.
 * What each number means: docs/PAYMENTS.md → Platform revenue. The numbers come from `admin_finance_months`.
 */

/** Same keys as the `business_expenses.category` check (20260110090000). */
export const EXPENSE_CATEGORIES = ["hosting", "sms", "maps", "marketing", "salaries", "permits", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  hosting: "Hosting & software",
  sms: "SMS",
  maps: "Maps",
  marketing: "Marketing",
  salaries: "Salaries",
  permits: "Permits & legal",
  other: "Other",
};

export type FinanceMonth = {
  /** First day of the Asia/Manila month, YYYY-MM-01. */
  month: string;
  commissionCentavos: number;
  voucherCentavos: number;
  providerFeeCentavos: number;
  /** Paid online top-ups whose provider fee isn't known yet. */
  providerFeesMissing: number;
  /** Rider credit corrections; can be negative. Not part of net. */
  adjustmentCentavos: number;
  /** Riders' money Norte holds at the month's end. Not income. */
  riderCreditHeldCentavos: number;
  expenses: Partial<Record<ExpenseCategory, number>>;
  delivered: number;
  activeCustomers: number;
  newCustomers: number;
  activeRiders: number;
};

export function financeTotals(m: FinanceMonth): {
  incomeCentavos: number;
  expenseCentavos: number;
  netCentavos: number;
  repeatCustomers: number;
  /** Null when nothing was delivered. */
  netPerDeliveryCentavos: number | null;
} {
  const entered = Object.values(m.expenses).reduce((sum, centavos) => sum + centavos, 0);
  const expenseCentavos = m.voucherCentavos + m.providerFeeCentavos + entered;
  const netCentavos = m.commissionCentavos - expenseCentavos;
  return {
    incomeCentavos: m.commissionCentavos,
    expenseCentavos,
    netCentavos,
    repeatCustomers: m.activeCustomers - m.newCustomers,
    netPerDeliveryCentavos: m.delivered > 0 ? Math.round(netCentavos / m.delivered) : null,
  };
}

/** Whole percent; null when the earlier number is zero or negative, where a percent would mislead. */
export function percentChange(current: number, previous: number): number | null {
  return previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
}
