"use client";

import {
  CANCEL_CASE_NOTE_MAX_CHARS,
  CancelCaseOutcome,
  cancelCaseNeedsAmount,
  cancelCaseOutcomeLabel,
  phpToCentavos,
} from "@norte/shared";
import { CheckCircle2 } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { resolveCancelCaseAction } from "@/app/(admin)/errands/actions";
import { Button } from "@/components/ui/button";

const fieldClass =
  "h-9 w-full rounded-xl border border-transparent bg-surface-muted px-2.5 text-xs text-ink shadow-well outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none " +
  "focus:ring-4 focus:ring-info/15";

/**
 * Close one "to settle" case: what happened to the goods the rider paid for,
 * the amount if Norte paid the rider back, and an optional note.
 */
export function CancelCaseResolveControl({
  caseId,
  suggestedCentavos,
}: {
  caseId: string;
  /** Receipt total, or the amount taken off the rider's declared cash. */
  suggestedCentavos: number;
}) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<CancelCaseOutcome | "">("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const needsAmount = outcome !== "" && cancelCaseNeedsAmount(outcome);
  const amountPhp = Number.parseFloat(amount.replace(/,/g, ""));
  const amountOk = !needsAmount || (Number.isFinite(amountPhp) && amountPhp > 0);
  const noteOk = note.trim().length <= CANCEL_CASE_NOTE_MAX_CHARS;
  const canSave = outcome !== "" && amountOk && noteOk;

  function close() {
    setOpen(false);
    setOutcome("");
    setAmount("");
    setNote("");
    setError(null);
  }

  function submit() {
    if (outcome === "") return;
    setError(null);
    startTransition(async () => {
      const result = await resolveCancelCaseAction(
        caseId,
        outcome,
        needsAmount ? phpToCentavos(amountPhp) : null,
        note,
        // Not the customer's fault until the form asks (F1.2 admin question, next task).
        false,
      );
      if (result.error) {
        setError(result.error);
        return;
      }
      close();
    });
  }

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <CheckCircle2 aria-hidden />
        Settle
      </Button>
    );
  }

  return (
    <div className="flex w-64 flex-col items-stretch gap-1.5 text-left">
      <label htmlFor={`${id}-outcome`} className="text-xs font-semibold text-ink">
        What happened to the goods?
      </label>
      <select
        id={`${id}-outcome`}
        autoFocus
        value={outcome}
        onChange={(e) => {
          const next = e.target.value as CancelCaseOutcome | "";
          setOutcome(next);
          if (next !== "" && cancelCaseNeedsAmount(next) && amount === "") {
            setAmount((suggestedCentavos / 100).toFixed(2));
          }
        }}
        className={fieldClass}
      >
        <option value="">Choose…</option>
        {Object.values(CancelCaseOutcome).map((value) => (
          <option key={value} value={value}>
            {cancelCaseOutcomeLabel[value]}
          </option>
        ))}
      </select>
      {needsAmount ? (
        <>
          <label htmlFor={`${id}-amount`} className="text-xs font-semibold text-ink">
            Paid back to the rider (₱)
          </label>
          <input
            id={`${id}-amount`}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={amountOk ? undefined : true}
            className={fieldClass}
          />
        </>
      ) : null}
      <label htmlFor={`${id}-note`} className="sr-only">
        Note (optional)
      </label>
      <textarea
        id={`${id}-note`}
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Note (optional), e.g. paid in cash at the office"
        className={`${fieldClass} h-auto resize-y py-2`}
      />
      <p className="text-[11px] leading-snug text-ink-muted">
        Only the rider and admins see this case. The rider updates their declared cash themselves.
      </p>
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="quiet" disabled={pending} onClick={close}>
          Cancel
        </Button>
        <Button size="sm" disabled={!canSave} loading={pending} onClick={submit}>
          Save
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
