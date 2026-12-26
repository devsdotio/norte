"use client";

import { Check, MessageSquareText, ShoppingBasket, TrendingUp, UserRound, X } from "lucide-react";
import { useId, useState } from "react";

import { answerBudgetRequestAction } from "@/app/(admin)/errands/actions";
import { peso, when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Details, KeyFacts, Person } from "@/components/ui/details";
import { labelClass, textareaClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import { TableFrame, rowActions, tableBody, tableHead } from "@/components/ui/table";
import type { BudgetRequestRow } from "@/lib/admin/budget-request-row";

const NOTE_MIN = 10;
const NOTE_MAX = 500;

/** Approve or decline for a customer who called; the reason is required (`admin_answer_budget`). */
function AnswerControl({ row }: { row: BudgetRequestRow }) {
  const [answer, setAnswer] = useState<boolean | null>(null);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setAnswer(false)}>
        <X aria-hidden />
        Decline
      </Button>
      <Button size="sm" onClick={() => setAnswer(true)}>
        <Check aria-hidden />
        Approve
      </Button>
      {answer === null ? null : <AnswerDialog row={row} approve={answer} onClose={() => setAnswer(null)} />}
    </>
  );
}

function AnswerDialog({ row, approve, onClose }: { row: BudgetRequestRow; approve: boolean; onClose: () => void }) {
  const id = useId();
  const [note, setNote] = useState("");
  return (
    <FormDialog
      icon={approve ? <Check /> : <X />}
      title={approve ? "Approve the bigger budget?" : "Decline the bigger budget?"}
      description={`You're answering for ${row.customerName}. The rider is told right away.`}
      submitLabel={approve ? "Approve" : "Decline"}
      tone={approve ? "primary" : "danger"}
      canSubmit={note.trim().length >= NOTE_MIN}
      action={() => answerBudgetRequestAction(row.id, approve, note)}
      success={approve ? "Bigger budget approved." : "Bigger budget declined."}
      onClose={onClose}
    >
      <KeyFacts
        items={[
          { icon: ShoppingBasket, label: "Budget now", value: peso(row.budgetCentavos) },
          {
            icon: TrendingUp,
            label: "New total",
            value: peso(row.requestedCentavos),
            note: `${peso(row.requestedCentavos - row.budgetCentavos)} more`,
            tone: "warning",
          },
        ]}
      />
      <Details
        className="my-5"
        items={[
          ["Rider", row.riderName, UserRound],
          ["Rider's note", row.note, MessageSquareText],
        ]}
      />
      <label htmlFor={id} className={labelClass}>
        {approve ? "Why approve?" : "Why decline?"}
      </label>
      <textarea
        id={id}
        rows={3}
        value={note}
        maxLength={NOTE_MAX}
        onChange={(e) => setNote(e.target.value)}
        placeholder={approve ? "Customer called and said yes to ₱650" : "Customer called and said no"}
        className={textareaClass}
      />
      <p className="mt-1 text-xs text-ink-muted">At least {NOTE_MIN} characters.</p>
    </FormDialog>
  );
}

/**
 * F6.5 — riders waiting for a customer to approve spending more than the budget. Ops can call either side and
 * answer for a customer who can't use the app.
 */
export function BudgetRequestsTable({ rows }: { rows: BudgetRequestRow[] }) {
  return (
    <TableFrame minWidth={980} label="Budget requests">
      <thead className={tableHead}>
        <tr>
          <th>Asked</th>
          <th>Rider</th>
          <th>Customer</th>
          <th>Rider&apos;s note</th>
          <th className="text-right">New total</th>
          <th>
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="text-ink-muted">{when(row.createdAt)}</td>
            <td>
              <Person avatar name={row.riderName} phone={row.riderPhone} />
            </td>
            <td>
              <Person name={row.customerName} phone={row.customerPhone} />
            </td>
            <td className="max-w-56 text-ink-muted">{row.note ?? "—"}</td>
            <td className="text-right tabular-nums">
              <span className="block font-semibold">{peso(row.requestedCentavos)}</span>
              <Badge tone="warning" icon={TrendingUp} className="mt-1">
                {peso(row.requestedCentavos - row.budgetCentavos)} over {peso(row.budgetCentavos)}
              </Badge>
            </td>
            <td className={rowActions}>
              <AnswerControl row={row} />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
