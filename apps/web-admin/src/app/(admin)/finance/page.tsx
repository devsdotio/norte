import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, financeTotals } from "@norte/shared";
import { Banknote, Download, PiggyBank, Receipt, ReceiptText, Scale, Wallet } from "lucide-react";
import type { Metadata } from "next";

import { AdminHeader } from "@/components/admin/header";
import { ExpenseForm } from "@/components/finance/expense-forms";
import { ExpensesTable } from "@/components/finance/expenses-table";
import { FinanceChart } from "@/components/finance/finance-chart";
import { GrowthCard } from "@/components/finance/growth-card";
import { MonthPicker } from "@/components/finance/month-picker";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { fetchExpenses, fetchFinanceDays, fetchFinanceMonths } from "@/lib/admin/finance";
import { monthLabel, monthOptions, parseMonth, signedPeso } from "@/lib/admin/finance-rows";
import { monthEndDate } from "@/lib/admin/finance-series";
import { manilaDate, manilaMonth } from "@/lib/admin/promo-rows";
import { friendlyAdminError } from "@/lib/friendly-error";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Finance" };

type BreakdownItem = {
  label: string;
  centavos: number;
  automatic: boolean;
};

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const params = await searchParams;
  const options = monthOptions();
  const month = parseMonth(typeof params.month === "string" ? params.month : undefined);
  const isCurrent = month === manilaMonth();
  const label = monthLabel(month);
  const endDay = isCurrent ? manilaDate() : monthEndDate(month);

  // Each part loads on its own: a failed read shows its notice or gracefully falls back, never zeros.
  const [monthsR, daysR, expensesR] = await Promise.allSettled([
    fetchFinanceMonths(month, 24),
    fetchFinanceDays(endDay, 60),
    fetchExpenses(month),
  ]);
  const months = monthsR.status === "fulfilled" ? monthsR.value : null;
  const days = daysR.status === "fulfilled" ? daysR.value : null;
  const current = months?.at(-1);
  const previous = months?.at(-2);
  const totals = current ? financeTotals(current) : null;
  const note = isCurrent ? `${label} so far` : label;

  const spent: BreakdownItem[] = current
    ? [
        { label: "Vouchers", centavos: current.voucherCentavos, automatic: true },
        { label: "Xendit fees", centavos: current.xenditFeeCentavos, automatic: true },
        ...EXPENSE_CATEGORIES.map((c): BreakdownItem => ({
          label: EXPENSE_CATEGORY_LABEL[c],
          centavos: current.expenses[c] ?? 0,
          automatic: false,
        })),
      ]
        .filter((item) => item.centavos !== 0)
        .sort((a, b) => b.centavos - a.centavos)
    : [];

  const expenseShareOfIncome =
    totals && totals.incomeCentavos > 0
      ? Math.round((totals.expenseCentavos / totals.incomeCentavos) * 100)
      : null;

  const expensesList = expensesR.status === "fulfilled" ? expensesR.value : null;
  const countedExpenses = expensesList ? expensesList.filter((e) => !e.voidedAt) : [];
  const countedSum = countedExpenses.reduce((sum, e) => sum + e.amountCentavos, 0);

  return (
    <>
      <AdminHeader
        section="Money"
        title="Finance"
        actions={<MonthPicker month={month} options={options} />}
        stats={
          current && totals
            ? [
                { label: "Income", value: signedPeso(totals.incomeCentavos), note: `commission, ${note}`, icon: Banknote },
                { label: "Expenses", value: signedPeso(totals.expenseCentavos), note, icon: Receipt, href: "#expenses" },
                { label: "Net", value: signedPeso(totals.netCentavos), note: `income minus expenses, ${note}`, icon: Scale },
                {
                  label: "Rider credit held",
                  value: signedPeso(current.riderCreditHeldCentavos),
                  note: "riders' money, not income",
                  icon: Wallet,
                },
              ]
            : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4">
        {monthsR.status === "rejected" ? (
          <Notice tone="danger" title="Couldn't load the numbers">
            {friendlyAdminError(monthsR.reason, "We couldn't load the numbers. Refresh the page to try again.")}
          </Notice>
        ) : null}

        {months && current && previous && totals ? (
          <>
            <FinanceChart months={months} days={days} />

            <div className="grid items-start gap-4 lg:grid-cols-2">
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle icon={PiggyBank}>Where the money went</CardTitle>
                    <p className="mt-0.5 text-xs text-ink-muted">{note}.</p>
                  </div>
                  <div className="text-right">
                    <p className="text-section tabular-nums text-ink">{signedPeso(totals.expenseCentavos)}</p>
                    {expenseShareOfIncome != null ? (
                      <Badge
                        tone={expenseShareOfIncome > 100 ? "danger" : expenseShareOfIncome > 75 ? "warning" : "neutral"}
                        dot={false}
                        className="mt-1"
                      >
                        {expenseShareOfIncome}% of income
                      </Badge>
                    ) : null}
                  </div>
                </div>

                {spent.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-line bg-surface-lavender/50 px-4 py-6 text-center text-sm text-ink-muted">
                    No expenses recorded{isCurrent ? " yet" : ""}.
                  </div>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {spent.map((item) => {
                      const pct =
                        totals.expenseCentavos > 0
                          ? Math.round((item.centavos / totals.expenseCentavos) * 100)
                          : 0;
                      const width = totals.expenseCentavos > 0 ? Math.max(4, Math.min(100, pct)) : 0;
                      return (
                        <li key={item.label}>
                          <div className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="flex min-w-0 items-center gap-2 text-ink">
                              <span className="truncate font-medium">{item.label}</span>
                              {item.automatic ? (
                                <span className="shrink-0 rounded-full bg-info-soft px-2 py-0.5 text-[11px] font-semibold text-info-ink">
                                  Auto
                                </span>
                              ) : null}
                            </span>
                            <span className="flex shrink-0 items-baseline gap-2.5 tabular-nums">
                              <span className="text-xs text-ink-muted">{pct}%</span>
                              <span className="font-semibold text-ink">{signedPeso(item.centavos)}</span>
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-muted">
                            <div
                              className={cn("h-full rounded-full", item.automatic ? "bg-info" : "bg-accent")}
                              style={{ width: `${width}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {current.xenditFeesMissing > 0 ? (
                  <Notice tone="warning" className="mt-4">
                    {current.xenditFeesMissing} Xendit {current.xenditFeesMissing === 1 ? "payment has" : "payments have"} no
                    fee recorded, so expenses may be higher.
                  </Notice>
                ) : null}

                <p className="mt-4 border-t border-line pt-3 text-xs text-ink-muted">
                  Rider credit corrections: {signedPeso(current.adjustmentCentavos)}. Not part of net.
                </p>
              </Card>

              <GrowthCard month={current} previous={previous} finished={!isCurrent} />
            </div>
          </>
        ) : null}

        <Card id="expenses">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle icon={ReceiptText}>Expenses</CardTitle>
              <p className="mt-0.5 text-xs text-ink-muted">
                Vouchers and Xendit fees are added automatically. Don&apos;t enter them here.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {expensesList && countedExpenses.length > 0 ? (
                <Badge tone="neutral" dot={false} className="py-1 text-xs">
                  <span className="tabular-nums">
                    {countedExpenses.length} counted · {signedPeso(countedSum)}
                  </span>
                </Badge>
              ) : null}
              <a href={`/api/finance-export?month=${month.slice(0, 7)}`} download className={buttonClass("outline", "sm")}>
                <Download aria-hidden />
                Download CSV
              </a>
            </div>
          </div>

          {/* A past month starts with no date, so nothing lands in the wrong month unnoticed. */}
          <ExpenseForm key={month} today={manilaDate()} initialDate={isCurrent ? manilaDate() : ""} />

          {expensesR.status === "rejected" ? (
            <Notice tone="danger" title="Couldn't load the expenses" className="mt-4">
              {friendlyAdminError(expensesR.reason, "We couldn't load the expenses. Refresh the page to try again.")}
            </Notice>
          ) : (
            <ExpensesTable expenses={expensesR.value} monthLabel={label} />
          )}
        </Card>

        <p className="text-xs text-ink-muted">Management view — not official accounting books.</p>
      </div>
    </>
  );
}
