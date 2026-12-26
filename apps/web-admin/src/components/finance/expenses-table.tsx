"use client";

import { EXPENSE_CATEGORY_LABEL } from "@norte/shared";
import { Ban, CalendarDays, Receipt, ReceiptText, Shapes, StickyNote, UserRound } from "lucide-react";
import { useState } from "react";

import { VoidExpenseControl } from "@/components/finance/expense-forms";
import { Badge } from "@/components/ui/badge";
import { Details, KeyFacts, SheetSection } from "@/components/ui/details";
import { expenseIcon } from "@/components/ui/icons";
import { DetailsSheet } from "@/components/ui/modal";
import { EmptyState, Notice } from "@/components/ui/notice";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import { signedPeso, type ExpenseRow } from "@/lib/admin/finance-rows";
import { cn } from "@/lib/utils";

type ExpenseFilter = "all" | "counted" | "voided";

const formatDay = (date: string) =>
  new Date(date).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "UTC" });

export function ExpensesTable({
  expenses,
  monthLabel,
}: {
  expenses: ExpenseRow[];
  monthLabel: string;
}) {
  const [filter, setFilter] = useState<ExpenseFilter>("all");

  if (expenses.length === 0) {
    return (
      <EmptyState icon={ReceiptText} title={`No expenses entered for ${monthLabel}`}>
        Add hosting, SMS, salaries and other costs to see the real net.
      </EmptyState>
    );
  }

  const countedCount = expenses.filter((e) => !e.voidedAt).length;
  const voidedCount = expenses.length - countedCount;
  const activeFilter: ExpenseFilter = voidedCount === 0 ? "all" : filter;

  const visible = expenses.filter((e) => {
    if (activeFilter === "counted") return !e.voidedAt;
    if (activeFilter === "voided") return Boolean(e.voidedAt);
    return true;
  });

  const filters: ReadonlyArray<{ id: ExpenseFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: expenses.length },
    { id: "counted", label: "Counted", count: countedCount },
    { id: "voided", label: "Voided", count: voidedCount },
  ];

  return (
    <>
      {voidedCount > 0 ? (
        <div className="px-5 pb-3">
          <div
            role="group"
            aria-label="Filter expenses"
            className="inline-flex items-center rounded-xl border border-line bg-surface-muted p-1"
          >
            {filters.map((item) => {
              const selected = activeFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs transition-colors duration-fast",
                    selected
                      ? "bg-surface-card font-semibold text-ink shadow-rim"
                      : "font-medium text-ink-muted hover:text-ink",
                  )}
                >
                  <span>{item.label}</span>
                  <span className="tabular-nums text-ink-subtle">{item.count}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <TableFrame minWidth={720} label="Expenses">
        <thead className={tableHead}>
          <tr>
            <th>Paid to</th><th>Date</th><th>Category</th><th>Added by</th><th className="text-right">Amount</th>
            <th><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody className={tableBody}>
          {visible.map((e) => {
            const CategoryIcon = expenseIcon[e.category];
            const amount = signedPeso(e.amountCentavos);
            const control = e.voidedAt ? null : (
              <VoidExpenseControl id={e.id} summary={`${amount} to ${e.payee} · ${formatDay(e.spentOn)}`} />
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
                          { icon: Receipt, label: "Amount", value: amount, note: e.voidedAt ? "not counted" : `counted in ${monthLabel}` },
                          { icon: CalendarDays, label: "Date paid", value: formatDay(e.spentOn) },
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
                <td className="whitespace-nowrap text-ink-muted">{formatDay(e.spentOn)}</td>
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
    </>
  );
}
