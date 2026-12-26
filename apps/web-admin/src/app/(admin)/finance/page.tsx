import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, financeTotals } from "@norte/shared";
import { Banknote, Download, PiggyBank, Receipt, ReceiptText, Scale, Wallet } from "lucide-react";
import type { Metadata } from "next";

import { AdminHeader } from "@/components/admin/header";
import { ExpenseForm, VoidExpenseControl } from "@/components/finance/expense-forms";
import { FinanceChart } from "@/components/finance/finance-chart";
import { GrowthCard } from "@/components/finance/growth-card";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState, Notice } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
import { fetchExpenses, fetchFinanceMonths } from "@/lib/admin/finance";
import { monthLabel, monthOptions, parseMonth, signedPeso } from "@/lib/admin/finance-rows";
import { manilaDate, manilaMonth } from "@/lib/admin/promo-rows";
import { friendlyAdminError } from "@/lib/friendly-error";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Finance" };

const day = (date: string) =>
  new Date(date).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });

export default async function FinancePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const params = await searchParams;
  const month = parseMonth(typeof params.month === "string" ? params.month : undefined);
  const isCurrent = month === manilaMonth();
  const label = monthLabel(month);

  // Each part loads on its own: a failed read shows its notice, never zeros.
  const [monthsR, expensesR] = await Promise.allSettled([fetchFinanceMonths(month), fetchExpenses(month)]);
  const months = monthsR.status === "fulfilled" ? monthsR.value : null;
  const current = months?.at(-1);
  const previous = months?.at(-2);
  const totals = current ? financeTotals(current) : null;
  const note = isCurrent ? `${label} so far` : label;

  const spent: [string, number][] = current
    ? [
        ["Vouchers", current.voucherCentavos] as [string, number],
        ["Xendit fees", current.xenditFeeCentavos] as [string, number],
        ...EXPENSE_CATEGORIES.map((c): [string, number] => [EXPENSE_CATEGORY_LABEL[c], current.expenses[c] ?? 0]),
      ].filter(([, centavos]) => centavos !== 0)
    : [];

  return (
    <>
      <AdminHeader
        section="Money"
        title="Finance"
        actions={
          <form method="get" className="flex items-center gap-2">
            <label htmlFor="finance-month" className="sr-only">Month</label>
            <select
              id="finance-month"
              name="month"
              key={month}
              defaultValue={month.slice(0, 7)}
              className="h-11 rounded-2xl bg-surface-card px-3 text-sm font-semibold text-ink"
            >
              {monthOptions().map((m) => <option key={m} value={m.slice(0, 7)}>{monthLabel(m)}</option>)}
            </select>
            <button type="submit" className={buttonClass("primary", "md")}>Show</button>
          </form>
        }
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
        <p className="text-sm text-ink-muted">A management view, not official accounting books.</p>

        {monthsR.status === "rejected" ? (
          <Notice tone="danger" title="Couldn't load the numbers">
            {friendlyAdminError(monthsR.reason, "We couldn't load the numbers. Refresh the page to try again.")}
          </Notice>
        ) : null}

        {months && current && previous && totals ? (
          <>
            <FinanceChart months={months} />
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <Card>
                <CardTitle icon={PiggyBank}>Where the money went</CardTitle>
                <p className="mt-0.5 text-xs text-ink-muted">{note}.</p>
                {spent.length === 0 ? (
                  <p className="mt-3 text-sm text-ink-muted">No expenses recorded{isCurrent ? " yet" : ""}.</p>
                ) : (
                  <dl className="mt-3">
                    {[...spent, ["Total", totals.expenseCentavos] as [string, number]].map(([name, centavos]) => (
                      <div
                        key={name}
                        className="flex justify-between gap-3 border-b border-line py-2.5 text-sm last:border-0 last:font-semibold"
                      >
                        <dt className="text-ink">{name}</dt>
                        <dd className="tabular-nums text-ink">{signedPeso(centavos)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {current.xenditFeesMissing > 0 ? (
                  <Notice tone="warning" className="mt-3">
                    {current.xenditFeesMissing} Xendit {current.xenditFeesMissing === 1 ? "payment has" : "payments have"} no
                    fee recorded, so expenses may be higher.
                  </Notice>
                ) : null}
                <p className="mt-3 text-xs text-ink-muted">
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
            <a href={`/api/finance-export?month=${month.slice(0, 7)}`} download className={buttonClass("outline", "sm")}>
              <Download aria-hidden />
              Download CSV
            </a>
          </div>
          {/* A past month starts with no date, so nothing lands in the wrong month unnoticed. */}
          <ExpenseForm key={month} today={manilaDate()} initialDate={isCurrent ? manilaDate() : ""} />

          {expensesR.status === "rejected" ? (
            <Notice tone="danger" title="Couldn't load the expenses" className="mt-4">
              {friendlyAdminError(expensesR.reason, "We couldn't load the expenses. Refresh the page to try again.")}
            </Notice>
          ) : expensesR.value.length === 0 ? (
            <EmptyState icon={ReceiptText} title={`No expenses entered for ${label}`}>
              Add hosting, SMS, salaries and other costs above to see the real net.
            </EmptyState>
          ) : (
            <TableFrame minWidth={760} label="Expenses">
              <thead className={tableHead}>
                <tr>
                  <th>Date</th><th>Paid to</th><th>Category</th><th className="text-right">Amount</th><th>Added by</th>
                  <th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className={tableBody}>
                {expensesR.value.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap">{day(e.spentOn)}</td>
                    <td className="max-w-xs break-words">
                      {e.payee}
                      {e.note ? <div className="text-xs text-ink-muted">{e.note}</div> : null}
                      {e.voidReason ? <div className="text-xs text-ink-muted">Voided: {e.voidReason}</div> : null}
                    </td>
                    <td>{EXPENSE_CATEGORY_LABEL[e.category]}</td>
                    <td className={cn("text-right tabular-nums", e.voidedAt && "text-ink-muted line-through")}>
                      {signedPeso(e.amountCentavos)}
                    </td>
                    <td>{e.addedBy}</td>
                    <td className="text-right">
                      {e.voidedAt ? <Badge tone="neutral">Voided</Badge> : <VoidExpenseControl id={e.id} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableFrame>
          )}
        </Card>
      </div>
    </>
  );
}
