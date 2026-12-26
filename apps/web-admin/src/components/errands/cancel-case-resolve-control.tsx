"use client";

import {
  CANCEL_CASE_NOTE_MAX_CHARS,
  CancelCaseKind,
  anyCancelCaseOutcomeLabel,
  cancelCaseNeedsAmount,
  cancelCaseOutcomesFor,
  type AnyCancelCaseOutcome,
} from "@norte/shared";
import { CheckCircle2, HandCoins } from "lucide-react";
import { useId, useState } from "react";

import { resolveCancelCaseAction } from "@/app/(admin)/errands/actions";
import { pesoInputToCentavos } from "@/components/credit/money";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

const FAULT_CHOICES = [
  { value: true, label: "Yes" },
  { value: false, label: "No" },
] as const;

type Props = {
  caseId: string;
  /** Which outcomes to offer (the server refuses the other kind's). */
  kind?: CancelCaseKind;
  /** Which errand it is, in words. */
  summary: string;
  /** Receipt total, or the amount taken off the rider's declared cash. */
  suggestedCentavos: number;
};

/**
 * Close one "to settle" case: what happened to the goods the rider paid for
 * (or, for a Padeliver parcel case, where the parcel ended up),
 * the amount if Norte paid the rider back, whether it was the customer's fault
 * (required; F1.2 no-show count), and an optional note.
 */
export function CancelCaseResolveControl(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <CheckCircle2 aria-hidden />
        Settle
      </Button>
      {open ? <SettleDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SettleDialog({
  caseId,
  kind = CancelCaseKind.Goods,
  summary,
  suggestedCentavos,
  onClose,
}: Props & { onClose: () => void }) {
  const id = useId();
  const [outcome, setOutcome] = useState<AnyCancelCaseOutcome | "">("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  // F1.2, required: "yes" counts as a no-show on the customer's track record.
  const [atFault, setAtFault] = useState<boolean | null>(null);

  const needsAmount = outcome !== "" && cancelCaseNeedsAmount(outcome);
  // Strict: "5OO" or "12abc" is refused, not read as ₱5 / ₱12 (audit 2026-12-21).
  const amountCentavos = pesoInputToCentavos(amount);
  const amountOk = !needsAmount || (Number.isFinite(amountCentavos) && amountCentavos > 0);
  const noteOk = note.trim().length <= CANCEL_CASE_NOTE_MAX_CHARS;

  return (
    <FormDialog
      icon={<HandCoins />}
      title="Settle this errand"
      description={summary}
      submitLabel="Save"
      canSubmit={outcome !== "" && amountOk && noteOk && atFault !== null}
      problem={noteOk ? null : `Keep the note under ${CANCEL_CASE_NOTE_MAX_CHARS} characters.`}
      action={async () => {
        if (outcome === "" || atFault === null) return { error: "Choose what happened first." };
        return resolveCancelCaseAction(caseId, outcome, needsAmount ? amountCentavos : null, note, atFault);
      }}
      success="Errand settled."
      onClose={onClose}
    >
      <div className="grid gap-5">
        <div>
          <label htmlFor={`${id}-outcome`} className={labelClass}>
            {kind === CancelCaseKind.Parcel ? "Where did the parcel end up?" : "What happened to the goods?"}
          </label>
          <select
            id={`${id}-outcome`}
            value={outcome}
            onChange={(e) => {
              const next = e.target.value as AnyCancelCaseOutcome | "";
              setOutcome(next);
              if (next !== "" && cancelCaseNeedsAmount(next) && amount === "") {
                setAmount((suggestedCentavos / 100).toFixed(2));
              }
            }}
            className={inputClass}
          >
            <option value="">Choose…</option>
            {cancelCaseOutcomesFor(kind).map((value) => (
              <option key={value} value={value}>
                {anyCancelCaseOutcomeLabel(value)}
              </option>
            ))}
          </select>
        </div>
        {needsAmount ? (
          <div>
            <label htmlFor={`${id}-amount`} className={labelClass}>
              Paid back to the rider (₱)
            </label>
            <input
              id={`${id}-amount`}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-invalid={amountOk ? undefined : true}
              className={inputClass}
            />
          </div>
        ) : null}
        <fieldset>
          <legend className={labelClass}>Was this the customer&apos;s fault? (no-show, fake order)</legend>
          <div className="flex gap-2">
            {FAULT_CHOICES.map((choice) => (
              <label
                key={choice.label}
                className={cn(
                  "relative flex h-10 flex-1 cursor-pointer items-center justify-center rounded-xl text-sm font-semibold shadow-rim",
                  "transition duration-fast has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-info/15",
                  atFault === choice.value ? "bg-info-soft text-info-ink" : "bg-surface-card text-ink-muted hover:text-ink",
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
          <p className="mt-1 text-xs text-ink-muted">
            &ldquo;Yes&rdquo; counts as a no-show on the customer&apos;s record, which riders see.
          </p>
        </fieldset>
        <div>
          <label htmlFor={`${id}-note`} className={labelClass}>
            Note (optional)
          </label>
          <textarea
            id={`${id}-note`}
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. paid in cash at the office"
            className={textareaClass}
          />
          <p className="mt-1 text-xs text-ink-muted">
            {kind === CancelCaseKind.Parcel
              ? "Only the rider and admins see this case. No money is recorded on a parcel case."
              : "Only the rider and admins see this case. The rider updates their declared cash themselves."}
          </p>
        </div>
      </div>
    </FormDialog>
  );
}
