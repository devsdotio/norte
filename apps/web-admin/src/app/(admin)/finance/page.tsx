import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, financeTotals } from "@norte/shared";
import { Banknote, Download, PiggyBank, Receipt, ReceiptText, Scale, Wallet } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { AdminHeader, AdminHeaderStats } from "@/components/admin/header";
import { AddExpenseControl } from "@/components/finance/expense-forms";
import { ExpensesTable } from "@/components/finance/expenses-table";
import { FinanceChart } from "@/components/finance/finance-chart";
import { GrowthCard } from "@/components/finance/growth-card";
import { MonthPicker } from "@/components/finance/month-picker";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { HeaderStatsSkeleton, Skeleton, TableCardSkeleton } from "@/components/ui/skeleton";
import { TableCard } from "@/components/ui/table";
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

type Settled<T> = { ok: true; value: T } | { ok: false; reason: unknown };

function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  return promise.then(
    (value): Settled<T> => ({ ok: true, value }),
    (reason: unknown): Settled<T> => ({ ok: false, reason }),
  );
}

type MonthsData = Awaited<ReturnType<typeof fetchFinanceMonths>>;
type DaysData = Awaited<ReturnType<typeof fetchFinanceDays>>;
type ExpensesData = Awaited<ReturnType<typeof fetchExpenses>>;

async function FinanceStats({
  monthsP,
  note,
}: {
  monthsP: Promise<Settled<MonthsData>>;
  note: string;
}) {
  const monthsR = await monthsP;
  if (!monthsR.ok) return null;
  const current = monthsR.value.at(-1);
  if (!current) return null;
  const totals = financeTotals(current);

  return (
    <AdminHeaderStats
      stats={[
        { label: "Income", value: signedPeso(totals.incomeCentavos), note: `commission, ${note}`, icon: Banknote },
        { label: "Expenses", value: signedPeso(totals.expenseCentavos), note, icon: Receipt, href: "#expenses" },
        { label: "Net", value: signedPeso(totals.netCentavos), note: `income minus expenses, ${note}`, icon: Scale },
        {
          label: "Rider credit held",
          value: signedPeso(current.riderCreditHeldCentavos),
          note: "riders' money, not income",
          icon: Wallet,
        },
      ]}
    />
  );
}

function FinanceOverviewFallback() {
  return (
    <>
      <Card>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex gap-1.5">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-6 w-20 rounded-lg" />
              ))}
            </div>
            <Skeleton className="mt-3 h-9 w-44 rounded-xl" />
            <Skeleton className="mt-2 h-4 w-56" />
          </div>
          <Skeleton className="h-9 w-72 max-w-full rounded-xl" />
        </div>
        <Skeleton className="mt-5 h-72 rounded-xl" />
        <div className="mt-3 flex justify-between border-t border-line pt-3">
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="h-3.5 w-36" />
        </div>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-2 h-3 w-28" />
          <div className="mt-4 space-y-3">
            {[85, 55, 35].map((w, i) => (
              <div key={i} className="space-y-1.5">
                <div className="flex justify-between">
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="h-3.5 w-20" />
                </div>
                <Skeleton className="h-1.5 w-full rounded-full" style={{ width: `${w}%` }} />
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <Skeleton className="h-4 w-28" />
          <Skeleton className="mt-2 h-3 w-48" />
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-xl" />
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}

async function FinanceOverview({
  monthsP,
  daysP,
  isCurrent,
  note,
}: {
  monthsP: Promise<Settled<MonthsData>>;
  daysP: Promise<Settled<DaysData>>;
  isCurrent: boolean;
  note: string;
}) {
  const [monthsR, daysR] = await Promise.all([monthsP, daysP]);
  if (!monthsR.ok) {
    return (
      <Notice tone="danger" title="Couldn't load the numbers">
        {friendlyAdminError(monthsR.reason, "We couldn't load the numbers. Refresh the page to try again.")}
      </Notice>
    );
  }
  const months = monthsR.value;
  const days = daysR.ok ? daysR.value : null;
  const current = months.at(-1);
  const previous = months.at(-2);
  if (!current || !previous) return null;

  const totals = financeTotals(current);
  const spent: BreakdownItem[] = [
    { label: "Vouchers", centavos: current.voucherCentavos, automatic: true },
    { label: "Payment provider fees", centavos: current.providerFeeCentavos, automatic: true },
    ...EXPENSE_CATEGORIES.map((c): BreakdownItem => ({
      label: EXPENSE_CATEGORY_LABEL[c],
      centavos: current.expenses[c] ?? 0,
      automatic: false,
    })),
  ]
    .filter((item) => item.centavos !== 0)
    .sort((a, b) => b.centavos - a.centavos);

  const expenseShareOfIncome =
    totals.incomeCentavos > 0
      ? Math.round((totals.expenseCentavos / totals.incomeCentavos) * 100)
      : null;

  return (
    <>
      <FinanceChart months={months} days={days} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex h-full flex-col">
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

          {current.providerFeesMissing > 0 ? (
            <Notice tone="warning" className="mt-4">
              {current.providerFeesMissing} online {current.providerFeesMissing === 1 ? "payment has" : "payments have"} no
              fee recorded, so expenses may be higher.
            </Notice>
          ) : null}

          <div className="mt-auto pt-4">
            <p className="border-t border-line pt-3 text-xs text-ink-muted">
              Rider credit corrections: {signedPeso(current.adjustmentCentavos)}. Not part of net.
            </p>
          </div>
        </Card>

        <GrowthCard month={current} previous={previous} finished={!isCurrent} />
      </div>
    </>
  );
}

async function FinanceExpensesSection({
  expensesP,
  month,
  label,
  isCurrent,
}: {
  expensesP: Promise<Settled<ExpensesData>>;
  month: string;
  label: string;
  isCurrent: boolean;
}) {
  const expensesR = await expensesP;
  const expensesList = expensesR.ok ? expensesR.value : null;
  const countedExpenses = expensesList ? expensesList.filter((e) => !e.voidedAt) : [];
  const countedSum = countedExpenses.reduce((sum, e) => sum + e.amountCentavos, 0);

  return (
    <div id="expenses" className="scroll-mt-28">
      <TableCard
        icon={ReceiptText}
        title={`Expenses in ${label}`}
        description="Vouchers and payment provider fees are counted above on their own; they aren't in this list."
        actions={
          <>
            {countedExpenses.length > 0 ? (
              <Badge tone="neutral" className="py-1 text-xs">
                <span className="tabular-nums">
                  {countedExpenses.length} counted · {signedPeso(countedSum)}
                </span>
              </Badge>
            ) : null}
            <a href={`/api/finance-export?month=${month.slice(0, 7)}`} download className={buttonClass("outline", "sm")}>
              <Download aria-hidden />
              Download CSV
            </a>
            {/* A past month starts with no date, so nothing lands in the wrong month unnoticed. */}
            <AddExpenseControl today={manilaDate()} initialDate={isCurrent ? manilaDate() : ""} />
          </>
        }
      >
        {!expensesR.ok ? (
          <Notice tone="danger" title="Couldn't load the expenses" className="mx-5 mb-5">
            {friendlyAdminError(expensesR.reason, "We couldn't load the expenses. Refresh the page to try again.")}
          </Notice>
        ) : (
          <ExpensesTable key={month} expenses={expensesR.value} monthLabel={label} />
        )}
      </TableCard>
    </div>
  );
}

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
  const note = isCurrent ? `${label} so far` : label;

  // Each part loads on its own and streams independently: a failed or slow read never blocks the others.
  const monthsP = settle(fetchFinanceMonths(month, 24));
  const daysP = settle(fetchFinanceDays(endDay, 60));
  const expensesP = settle(fetchExpenses(month));

  return (
    <>
      <AdminHeader
        section="Money"
        title="Finance"
        actions={<MonthPicker month={month} options={options} />}
      />

      <Suspense fallback={<HeaderStatsSkeleton count={4} />}>
        <FinanceStats monthsP={monthsP} note={note} />
      </Suspense>

      <div className="grid grid-cols-1 gap-4">
        <Suspense fallback={<FinanceOverviewFallback />}>
          <FinanceOverview monthsP={monthsP} daysP={daysP} isCurrent={isCurrent} note={note} />
        </Suspense>

        <Suspense
          fallback={
            <div id="expenses" className="scroll-mt-28">
              <TableCardSkeleton columns={["Paid to", "Date", "Category", "Added by", "Amount"]} rows={4} />
            </div>
          }
        >
          <FinanceExpensesSection expensesP={expensesP} month={month} label={label} isCurrent={isCurrent} />
        </Suspense>

        <p className="text-xs text-ink-muted">Management view — not official accounting books.</p>
      </div>
    </>
  );
}
