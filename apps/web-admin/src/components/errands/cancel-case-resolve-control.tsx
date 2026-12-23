"use client";

import {
  CANCEL_CASE_NOTE_MAX_CHARS,
  CancelCaseKind,
  anyCancelCaseOutcomeLabel,
  cancelCaseNeedsAmount,
  cancelCaseOutcomesFor,
  type AnyCancelCaseOutcome,
} from "@norte/shared";
import { CheckCircle2 } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { resolveCancelCaseAction } from "@/app/(admin)/errands/actions";
import { pesoInputToCentavos } from "@/components/credit/money";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const FAULT_CHOICES = [
  { value: true, label: "Yes" },
  { value: false, label: "No" },
] as const;

const fieldClass =
  "h-9 w-full rounded-xl border border-transparent bg-surface-muted px-2.5 text-xs text-ink shadow-well outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none " +
  "focus:ring-4 focus:ring-info/15";

/**
 * Close one "to settle" case: what happened to the goods the rider paid for
 * (or, for a Padeliver parcel case, where the parcel ended up),
 * the amount if Norte paid the rider back, whether it was the customer's fault
 * (required; F1.2 no-show count), and an optional note.
 */
export function CancelCaseResolveControl({
  caseId,
  kind = CancelCaseKind.Goods,
  suggestedCentavos,
}: {
  caseId: string;
  /** Which outcomes to offer (the server refuses the other kind's). */
  kind?: CancelCaseKind;
  /** Receipt total, or the amount taken off the rider's declared cash. */
  suggestedCentavos: number;
}) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<AnyCancelCaseOutcome | "">("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  // F1.2, required: "yes" counts as a no-show on the customer's track record.
  const [atFault, setAtFault] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const needsAmount = outcome !== "" && cancelCaseNeedsAmount(outcome);
  // Strict: "5OO" or "12abc" is refused, not read as ₱5 / ₱12 (audit 2026-12-21).
  const amountCentavos = pesoInputToCentavos(amount);
  const amountOk = !needsAmount || (Number.isFinite(amountCentavos) && amountCentavos > 0);
  const noteOk = note.trim().length <= CANCEL_CASE_NOTE_MAX_CHARS;
  const canSave = outcome !== "" && amountOk && noteOk && atFault !== null;

  function close() {
    setOpen(false);
    setOutcome("");
    setAmount("");
    setNote("");
    setAtFault(null);
    setError(null);
  }

  function submit() {
    if (outcome === "" || atFault === null) return;
    setError(null);
    startTransition(async () => {
      const result = await resolveCancelCaseAction(
        caseId,
        outcome,
        needsAmount ? amountCentavos : null,
        note,
        atFault,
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
        {kind === CancelCaseKind.Parcel ? "Where did the parcel end up?" : "What happened to the goods?"}
      </label>
      <select
        id={`${id}-outcome`}
        autoFocus
        value={outcome}
        onChange={(e) => {
          const next = e.target.value as AnyCancelCaseOutcome | "";
          setOutcome(next);
          if (next !== "" && cancelCaseNeedsAmount(next) && amount === "") {
            setAmount((suggestedCentavos / 100).toFixed(2));
          }
        }}
        className={fieldClass}
      >
        <option value="">Choose…</option>
        {cancelCaseOutcomesFor(kind).map((value) => (
          <option key={value} value={value}>
            {anyCancelCaseOutcomeLabel(value)}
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
      <fieldset className="mt-0.5">
        <legend className="text-xs font-semibold text-ink">Was this the customer&apos;s fault? (no-show, fake order)</legend>
        <div className="mt-1 flex gap-1.5">
          {FAULT_CHOICES.map((choice) => (
            <label
              key={choice.label}
              className={cn(
                "flex h-9 flex-1 cursor-pointer items-center justify-center rounded-xl text-xs font-semibold shadow-well",
                "transition duration-fast has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-info/15",
                atFault === choice.value ? "bg-info-soft text-info-ink" : "bg-surface-muted text-ink-muted hover:text-ink",
              )}
            >
              <input
                type="radio"
                name={`${id}-fault`}
                className="sr-only"
                checked={atFault === choice.value}
                onChange={() => setAtFault(choice.value)}
              />
              {choice.label}
            </label>
          ))}
        </div>
        <p className="mt-1 text-[11px] leading-snug text-ink-muted">
          &ldquo;Yes&rdquo; counts as a no-show on the customer&apos;s record, which riders see.
        </p>
      </fieldset>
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
        {kind === CancelCaseKind.Parcel
          ? "Only the rider and admins see this case. No money is recorded on a parcel case."
          : "Only the rider and admins see this case. The rider updates their declared cash themselves."}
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
