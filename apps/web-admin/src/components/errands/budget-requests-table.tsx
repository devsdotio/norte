"use client";

import { Check, X } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { answerBudgetRequestAction } from "@/app/(admin)/errands/actions";
import type { BudgetRequestRow } from "@/lib/admin/budget-request-row";
import { Button } from "@/components/ui/button";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";

const NOTE_MIN = 10;
const NOTE_MAX = 500;

const fieldClass =
  "w-full rounded-xl border border-transparent bg-surface-muted px-2.5 py-2 text-xs text-ink shadow-well outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none " +
  "focus:ring-4 focus:ring-info/15";

function peso(centavos: number): string {
  return `₱${(centavos / 100).toLocaleString("en-PH", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
}

/** Approve or decline for a customer who called; the reason is required (`admin_answer_budget`). */
function AnswerControl({ requestId }: { requestId: string }) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function close() {
    setAnswer(null);
    setNote("");
    setError(null);
  }

  function submit() {
    if (answer === null) return;
    setError(null);
    startTransition(async () => {
      const result = await answerBudgetRequestAction(requestId, answer, note);
      if (result.error) {
        setError(result.error);
        return;
      }
      close();
    });
  }

  if (answer === null) {
    return (
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="outline" onClick={() => setAnswer(true)}>
          <Check aria-hidden />
          Approve
        </Button>
        <Button size="sm" variant="outline" onClick={() => setAnswer(false)}>
          <X aria-hidden />
          Decline
        </Button>
      </div>
    );
  }

  return (
    <div className="flex w-64 flex-col items-stretch gap-1.5 text-left">
      <label htmlFor={`${id}-note`} className="text-xs font-semibold text-ink">
        {answer ? "Why approve?" : "Why decline?"}
      </label>
      <textarea
        id={`${id}-note`}
        autoFocus
        rows={2}
        value={note}
        maxLength={NOTE_MAX}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Customer called and said yes to ₱650"
        className={`${fieldClass} resize-y`}
      />
      <p className="text-[11px] leading-snug text-ink-muted">At least {NOTE_MIN} characters. The rider is told the answer.</p>
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="quiet" disabled={pending} onClick={close}>
          Cancel
        </Button>
        <Button size="sm" loading={pending} disabled={note.trim().length < NOTE_MIN} onClick={submit}>
          {answer ? "Approve" : "Decline"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-right text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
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
          <th>New total</th>
          <th>Rider</th>
          <th>Customer</th>
          <th>Rider&apos;s note</th>
          <th className="text-right">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody className={tableBody}>
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="text-ink-muted">{when(row.createdAt)}</td>
            <td>
              <span className="font-semibold">{peso(row.requestedCentavos)}</span>
              <span className="block text-xs text-ink-muted">budget {peso(row.budgetCentavos)}</span>
            </td>
            <td>
              <span className="font-semibold">{row.riderName}</span>
              {row.riderPhone ? <span className="block text-xs text-ink-muted">{row.riderPhone}</span> : null}
            </td>
            <td>
              <span className="font-semibold">{row.customerName}</span>
              {row.customerPhone ? <span className="block text-xs text-ink-muted">{row.customerPhone}</span> : null}
            </td>
            <td className="max-w-56 text-ink-muted">{row.note ?? "—"}</td>
            <td className="text-right">
              <AnswerControl requestId={row.id} />
            </td>
          </tr>
        ))}
      </tbody>
    </TableFrame>
  );
}
