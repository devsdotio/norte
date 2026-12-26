import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, financeTotals } from "@norte/shared";
import {
  Ban,
  Banknote,
  CalendarDays,
  CreditCard,
  Download,
  type LucideIcon,
  PiggyBank,
  Receipt,
  ReceiptText,
  Scale,
  Shapes,
  StickyNote,
  Ticket,
  UserRound,
  Wallet,
} from "lucide-react";
import type { Metadata } from "next";

import { AdminHeader } from "@/components/admin/header";
import { AddExpenseControl, VoidExpenseControl } from "@/components/finance/expense-forms";
import { FinanceChart } from "@/components/finance/finance-chart";
import { GrowthCard } from "@/components/finance/growth-card";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Details, KeyFacts, SheetSection, type DetailItem } from "@/components/ui/details";
import { expenseIcon } from "@/components/ui/icons";
import { DetailsSheet } from "@/components/ui/modal";
import { EmptyState, Notice } from "@/components/ui/notice";
import { TableCard, TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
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

  const spent: [string, number, LucideIcon][] = current
    ? [
        ["Vouchers", current.voucherCentavos, Ticket] as [string, number, LucideIcon],
        ["Xendit fees", current.xenditFeeCentavos, CreditCard] as [string, number, LucideIcon],
        ...EXPENSE_CATEGORIES.map((c): [string, number, LucideIcon] => [
          EXPENSE_CATEGORY_LABEL[c],
          current.expenses[c] ?? 0,
          expenseIcon[c],
        ]),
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
                  <Details
                    className="mt-4 [&>div:last-child]:font-semibold"
                    items={[
                      ...spent.map(([name, centavos, icon]): DetailItem => [name, signedPeso(centavos), icon]),
                      ["Total", signedPeso(totals.expenseCentavos), Scale],
                    ]}
                  />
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

        <div id="expenses" className="scroll-mt-4">
          <TableCard
            icon={ReceiptText}
            title={`Expenses in ${label}`}
            description="Vouchers and Xendit fees are counted above on their own; they aren't in this list."
            actions={
              <>
                <a href={`/api/finance-export?month=${month.slice(0, 7)}`} download className={buttonClass("outline", "sm")}>
                  <Download aria-hidden />
                  Download CSV
                </a>
                {/* A past month starts with no date, so nothing lands in the wrong month unnoticed. */}
                <AddExpenseControl today={manilaDate()} initialDate={isCurrent ? manilaDate() : ""} />
              </>
            }
          >
            {expensesR.status === "rejected" ? (
              <Notice tone="danger" title="Couldn't load the expenses" className="mx-5 mb-5">
                {friendlyAdminError(expensesR.reason, "We couldn't load the expenses. Refresh the page to try again.")}
              </Notice>
            ) : expensesR.value.length === 0 ? (
              <EmptyState icon={ReceiptText} title={`No expenses entered for ${label}`}>
                Add hosting, SMS, salaries and other costs to see the real net.
              </EmptyState>
            ) : (
              <TableFrame minWidth={720} label="Expenses">
                <thead className={tableHead}>
                  <tr>
                    <th>Paid to</th><th>Date</th><th>Category</th><th>Added by</th><th className="text-right">Amount</th>
                    <th><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className={tableBody}>
                  {expensesR.value.map((e) => {
                    const CategoryIcon = expenseIcon[e.category];
                    const amount = signedPeso(e.amountCentavos);
                    const control = e.voidedAt ? null : (
                      <VoidExpenseControl id={e.id} summary={`${amount} to ${e.payee} · ${day(e.spentOn)}`} />
                    );
                    return (
                      <tr key={e.id}>
                        <td className="max-w-xs">
                          <DetailsSheet
                            trigger={
                              <span className="flex items-center gap-3">
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-info-soft text-info-ink">
                                  <CategoryIcon aria-hidden className="h-4 w-4" />
                                </span>
                                <span className="min-w-0">
                                  <span className="block break-words font-semibold">{e.payee}</span>
                                  {e.note ? <span className="block max-w-64 truncate text-xs text-ink-muted">{e.note}</span> : null}
                                </span>
                              </span>
                            }
                            icon={<CategoryIcon />}
                            title={`${amount} to ${e.payee}`}
                            description={e.voidedAt ? <Badge icon={Ban}>Voided</Badge> : undefined}
                            footer={control}
                          >
                            {e.voidedAt ? (
                              <Notice tone="warning" title="Voided: it doesn't count" className="mb-5">
                                {e.voidReason ?? "No reason given."}
                              </Notice>
                            ) : null}
                            <SheetSection icon={ReceiptText} title="Expense">
                              <KeyFacts
                                items={[
                                  { icon: Receipt, label: "Amount", value: amount, note: e.voidedAt ? "not counted" : `counted in ${label}` },
                                  { icon: CalendarDays, label: "Date paid", value: day(e.spentOn) },
                                ]}
                              />
                              <Details
                                className="mt-4"
                                items={[
                                  [
                                    "Category",
                                    <Badge key="c" tone="info" icon={CategoryIcon}>{EXPENSE_CATEGORY_LABEL[e.category]}</Badge>,
                                    Shapes,
                                  ],
                                  ["Added by", e.addedBy, UserRound],
                                  ["Note", e.note, StickyNote],
                                ]}
                              />
                            </SheetSection>
                          </DetailsSheet>
                        </td>
                        <td className="whitespace-nowrap text-ink-muted">{day(e.spentOn)}</td>
                        <td><Badge tone="info" icon={CategoryIcon}>{EXPENSE_CATEGORY_LABEL[e.category]}</Badge></td>
                        <td className="text-ink-muted">{e.addedBy}</td>
                        <td className={cn("text-right font-semibold tabular-nums", e.voidedAt && "font-normal text-ink-muted line-through")}>
                          {amount}
                        </td>
                        <td className={rowActions}>{control ?? <Badge icon={Ban}>Voided</Badge>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableFrame>
            )}
          </TableCard>
        </div>
      </div>
    </>
  );
}
