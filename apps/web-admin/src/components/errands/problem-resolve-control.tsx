"use client";

import {
  PROBLEM_OUTCOMES,
  PROBLEM_REPORTS,
  ProblemOutcome,
  checkProblemResolution,
  type ProblemOutcome as ProblemOutcomeValue,
} from "@norte/shared";
import { CheckCircle2, MessageSquareWarning } from "lucide-react";
import { useId, useState } from "react";

import { resolveProblemReportAction } from "@/app/(admin)/errands/actions";
import { pesoInputToCentavos } from "@/components/credit/money";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

const FAULT_CHOICES = [
  { value: true, label: "Yes" },
  { value: false, label: "No" },
] as const;

/** Only a refund or the right item brought can be the rider's fault (the table's check). */
function faultPossible(outcome: ProblemOutcomeValue | ""): boolean {
  return outcome === ProblemOutcome.RiderRefunded || outcome === ProblemOutcome.RiderFixed;
}

type Props = {
  reportId: string;
  /** Which errand it is, in words. */
  summary: string;
  /** What the customer said they overpaid, to start the refund amount from. */
  claimedCentavos: number | null;
};

/**
 * Close one problem report (F7.4): what happened, the amount when the rider paid the customer back, whether the
 * rider was at fault, and a reason the customer will see. Norte moves no money here.
 */
export function ProblemResolveControl(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <CheckCircle2 aria-hidden />
        Close
      </Button>
      {open ? <ResolveDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ResolveDialog({ reportId, summary, claimedCentavos, onClose }: Props & { onClose: () => void }) {
  const id = useId();
  const [outcome, setOutcome] = useState<ProblemOutcomeValue | "">("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [atFault, setAtFault] = useState<boolean | null>(null);

  const refund = outcome === ProblemOutcome.RiderRefunded;
  const amountCentavos = refund ? pesoInputToCentavos(amount) : null;
  const canFault = faultPossible(outcome);
  const fault = canFault ? atFault : false;
  const check = checkProblemResolution({
    outcome: outcome === "" ? null : outcome,
    refundedCentavos: amountCentavos != null && Number.isFinite(amountCentavos) ? amountCentavos : refund ? -1 : null,
    note,
  });
  const tooLong = [...note.trim()].length > PROBLEM_REPORTS.resolutionMaxChars;

  return (
    <FormDialog
      icon={<MessageSquareWarning />}
      title="Close this problem report"
      description={summary}
      submitLabel="Close report"
      canSubmit={!check.error && fault !== null}
      problem={tooLong ? check.error : null}
      action={async () => {
        if (outcome === "" || fault === null) return { error: "Choose what happened first." };
        if (check.error) return { error: check.error };
        return resolveProblemReportAction({
          reportId,
          outcome,
          refundedCentavos: refund ? amountCentavos : null,
          riderAtFault: fault,
          note,
        });
      }}
      success="Report closed. The customer was notified."
      onClose={onClose}
    >
      <div className="grid gap-5">
        <div>
          <label htmlFor={`${id}-outcome`} className={labelClass}>
            What happened?
          </label>
          <select
            id={`${id}-outcome`}
            value={outcome}
            onChange={(e) => {
              const next = e.target.value as ProblemOutcomeValue | "";
              setOutcome(next);
              if (!faultPossible(next)) setAtFault(null);
              if (next === ProblemOutcome.RiderRefunded && amount === "" && claimedCentavos != null) {
                setAmount((claimedCentavos / 100).toFixed(2));
              }
            }}
            className={inputClass}
          >
            <option value="">Choose…</option>
            {PROBLEM_OUTCOMES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        {refund ? (
          <div>
            <label htmlFor={`${id}-amount`} className={labelClass}>
              Paid back to the customer (₱)
            </label>
            <input
              id={`${id}-amount`}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-invalid={amountCentavos != null && Number.isFinite(amountCentavos) && amountCentavos > 0 ? undefined : true}
              className={inputClass}
            />
            <p className="mt-1 text-xs text-ink-muted">Recorded only. Norte does not move this money.</p>
          </div>
        ) : null}
        {canFault ? (
          <fieldset>
            <legend className={labelClass}>Was it the rider&apos;s fault?</legend>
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
          </fieldset>
        ) : null}
        <div>
          <label htmlFor={`${id}-note`} className={labelClass}>
            Reason
          </label>
          <textarea
            id={`${id}-note`}
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Called the rider; they paid back ₱50 in cash"
            className={textareaClass}
          />
          <p className="mt-1 text-xs text-ink-muted">
            The customer sees this in the app. {PROBLEM_REPORTS.resolutionMinChars}–{PROBLEM_REPORTS.resolutionMaxChars}{" "}
            characters.
          </p>
        </div>
      </div>
    </FormDialog>
  );
}
