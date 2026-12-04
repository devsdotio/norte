"use client";

import { CREDIT_REASON_MIN_CHARS, creditAdjustmentProblem } from "@norte/shared";
import { SlidersHorizontal } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { adjustRiderCreditAction } from "@/app/(admin)/topups/actions";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";

import { pesoInputToCentavos } from "./money";

const fieldClass =
  "h-9 w-full rounded-xl border border-transparent bg-surface-muted px-2.5 text-xs text-ink shadow-well outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none " +
  "focus:ring-4 focus:ring-info/15";

/**
 * Add or take off a rider's commission credit with a reason (F7.6). Every
 * adjustment is a ledger row with who did it and why; nothing is edited.
 */
export function CreditAdjustControl({ riderId, riderName }: { riderId: string; riderName: string }) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const magnitude = pesoInputToCentavos(amount);
  const signed = Number.isFinite(magnitude) ? (direction === "add" ? 1 : -1) * Math.abs(magnitude) : Number.NaN;
  const problem = amount.trim() === "" ? null : creditAdjustmentProblem(Number.isNaN(signed) ? 0 : signed, reason);
  const canSave = Number.isFinite(signed) && creditAdjustmentProblem(signed, reason) === null;

  function close() {
    setOpen(false);
    setDirection("add");
    setAmount("");
    setReason("");
    setError(null);
  }

  function submit() {
    if (!canSave) return;
    setError(null);
    startTransition(async () => {
      const result = await adjustRiderCreditAction(riderId, signed, reason);
      if (result.error) {
        setError(result.error);
        return;
      }
      close();
    });
  }

  if (!open) {
    return (
      <Button size="sm" variant="quiet" onClick={() => setOpen(true)}>
        <SlidersHorizontal aria-hidden />
        Adjust
      </Button>
    );
  }

  return (
    <div className="mt-1 flex w-60 flex-col gap-1.5">
      <fieldset className="flex gap-1.5">
        <legend className="sr-only">Add or take off credit for {riderName}</legend>
        {(["add", "remove"] as const).map((value) => (
          <Button
            key={value}
            size="sm"
            variant={direction === value ? "primary" : "outline"}
            aria-pressed={direction === value}
            onClick={() => setDirection(value)}
          >
            {value === "add" ? "Add" : "Take off"}
          </Button>
        ))}
      </fieldset>
      <label htmlFor={`${id}-amount`} className="text-xs font-semibold text-ink">
        Amount (₱)
      </label>
      <input
        id={`${id}-amount`}
        autoFocus
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        placeholder="e.g. 500"
        aria-invalid={amount.trim() !== "" && !Number.isFinite(magnitude) ? true : undefined}
        className={fieldClass}
      />
      <ReasonField
        value={reason}
        onChange={setReason}
        label="Reason for this credit adjustment"
        placeholder="e.g. GCash received outside the app, ref 1234567890123"
        minChars={CREDIT_REASON_MIN_CHARS}
        hint="Kept in the rider's credit history."
        rows={2}
      />
      {amount.trim() !== "" && !Number.isFinite(magnitude) ? (
        <p className="text-[11px] text-danger">Enter the amount in pesos, e.g. 500 or 250.50.</p>
      ) : problem && !/reason/i.test(problem) ? (
        <p className="text-[11px] text-danger">{problem}</p>
      ) : null}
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
