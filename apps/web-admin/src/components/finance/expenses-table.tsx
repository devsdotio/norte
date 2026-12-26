"use client";

import { EXPENSE_CATEGORY_LABEL } from "@norte/shared";
import { ReceiptText } from "lucide-react";
import { useState } from "react";

import { VoidExpenseControl } from "@/components/finance/expense-forms";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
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
        Add hosting, SMS, salaries and other costs above to see the real net.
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
    <div className="mt-4">
      {voidedCount > 0 ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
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

      <TableFrame minWidth={760} label="Expenses" className="mt-0">
        <thead className={tableHead}>
          <tr>
            <th>Date</th>
            <th>Paid to</th>
            <th>Category</th>
            <th className="text-right">Amount</th>
            <th>Added by</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className={tableBody}>
          {visible.map((e) => (
            <tr key={e.id} className={cn(e.voidedAt && "opacity-70")}>
              <td className="whitespace-nowrap text-ink-muted">{formatDay(e.spentOn)}</td>
              <td className="max-w-xs break-words">
                <div className="font-medium text-ink">{e.payee}</div>
                {e.note ? <div className="text-xs text-ink-muted">{e.note}</div> : null}
                {e.voidReason ? <div className="text-xs text-ink-muted">Voided: {e.voidReason}</div> : null}
              </td>
              <td>
                <Badge tone="neutral" dot={false}>
                  {EXPENSE_CATEGORY_LABEL[e.category]}
                </Badge>
              </td>
              <td
                className={cn(
                  "text-right font-semibold tabular-nums",
                  e.voidedAt && "font-medium text-ink-muted line-through",
                )}
              >
                {signedPeso(e.amountCentavos)}
              </td>
              <td className="text-ink-muted">{e.addedBy}</td>
              <td className="text-right">
                {e.voidedAt ? <Badge tone="neutral">Voided</Badge> : <VoidExpenseControl id={e.id} />}
              </td>
            </tr>
          ))}
        </tbody>
      </TableFrame>
    </div>
  );
}
