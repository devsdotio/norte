"use client";

import { CREDIT_REASON_MIN_CHARS, creditAdjustmentProblem } from "@norte/shared";
import { ArrowRight, Minus, Plus, SlidersHorizontal, Wallet } from "lucide-react";
import { useId, useState } from "react";

import { adjustRiderCreditAction } from "@/app/(admin)/topups/actions";
import { Button } from "@/components/ui/button";
import { KeyFacts } from "@/components/ui/details";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import { ReasonField } from "@/components/ui/reason-field";

import { peso, pesoInputToCentavos } from "./money";

type Props = { riderId: string; riderName: string; availableCentavos: number };

/**
 * Add or take off a rider's commission credit with a reason (F7.6). Every
 * adjustment is a ledger row with who did it and why; nothing is edited.
 */
export function CreditAdjustControl(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <SlidersHorizontal aria-hidden />
        Adjust credit
      </Button>
      {open ? <AdjustDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function AdjustDialog({ riderId, riderName, availableCentavos, onClose }: Props & { onClose: () => void }) {
  const id = useId();
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");

  const magnitude = pesoInputToCentavos(amount);
  const readable = Number.isFinite(magnitude);
  const signed = readable ? (direction === "add" ? 1 : -1) * Math.abs(magnitude) : Number.NaN;
  const typed = amount.trim() !== "";
  const problem = typed && readable ? creditAdjustmentProblem(signed, reason) : null;
  // The reason box counts its own missing characters.
  const amountProblem = typed && !readable ? "Enter the amount in pesos, e.g. 500 or 250.50." : problem && !/reason/i.test(problem) ? problem : null;

  return (
    <FormDialog
      icon={<Wallet />}
      title="Adjust credit"
      description={`${riderName}'s prepaid commission. Every change stays in their credit history.`}
      submitLabel={direction === "add" ? "Add credit" : "Take off credit"}
      tone={direction === "add" ? "primary" : "danger"}
      canSubmit={readable && creditAdjustmentProblem(signed, reason) === null}
      action={() => adjustRiderCreditAction(riderId, signed, reason)}
      success={`${peso(Math.abs(signed || 0))} ${direction === "add" ? "added to" : "taken off"} ${riderName}'s credit.`}
      onClose={onClose}
    >
      <div className="grid gap-5">
        <fieldset className="flex gap-2">
          <legend className="sr-only">Add or take off credit for {riderName}</legend>
          {(["add", "remove"] as const).map((value) => (
            <Button
              key={value}
              size="sm"
              className="h-10 flex-1 text-sm"
              variant={direction === value ? "blue" : "outline"}
              aria-pressed={direction === value}
              onClick={() => setDirection(value)}
            >
              {value === "add" ? <Plus aria-hidden /> : <Minus aria-hidden />}
              {value === "add" ? "Add" : "Take off"}
            </Button>
          ))}
        </fieldset>
        <div>
          <label htmlFor={`${id}-amount`} className={labelClass}>
            Amount (₱)
          </label>
          <input
            id={`${id}-amount`}
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="e.g. 500"
            aria-invalid={amountProblem ? true : undefined}
            aria-describedby={amountProblem ? `${id}-problem` : undefined}
            className={inputClass}
          />
          {amountProblem ? (
            <p id={`${id}-problem`} className="mt-1 text-xs text-danger">
              {amountProblem}
            </p>
          ) : null}
        </div>
        <ReasonField
          value={reason}
          onChange={setReason}
          label="Reason for this credit adjustment"
          placeholder="e.g. GCash received outside the app, ref 1234567890123"
          minChars={CREDIT_REASON_MIN_CHARS}
          rows={2}
        />
        <KeyFacts
          items={[
            { icon: Wallet, label: "Available now", value: peso(availableCentavos) },
            {
              icon: ArrowRight,
              label: "After this change",
              value: readable ? peso(availableCentavos + signed) : "—",
              tone: !readable ? "default" : signed < 0 ? "danger" : "success",
            },
          ]}
        />
      </div>
    </FormDialog>
  );
}
