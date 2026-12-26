"use client";

import { CREDIT_REASON_MIN_CHARS } from "@norte/shared";
import { Check, X } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { reviewTopupAction } from "@/app/(admin)/topups/actions";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";

import { peso, pesoInputToCentavos } from "./money";

type Mode = "idle" | "approve" | "reject";

const fieldClass =
  "h-9 w-full rounded-xl border border-field bg-surface-card px-2.5 text-xs text-ink outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info " +
  "focus:ring-4 focus:ring-info/15";

/**
 * Approve or reject one manual top-up. Approving asks for the amount ops sees
 * in Norte's GCash history (it adds real credit, and the server checks it
 * equals the rider's amount); rejecting needs a reason the rider sees.
 */
export function TopupReviewControl({
  topupId,
  amountCentavos,
  gcashReference,
}: {
  topupId: string;
  amountCentavos: number;
  /** Always set on a manual top-up; null only if the row isn't one. */
  gcashReference: string | null;
}) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<Mode>("idle");
  const [note, setNote] = useState("");
  const [verified, setVerified] = useState("");
  const [error, setError] = useState<string | null>(null);
  const noteOk = note.trim().length >= CREDIT_REASON_MIN_CHARS;
  const verifiedCentavos = pesoInputToCentavos(verified);
  const verifiedOk = Number.isFinite(verifiedCentavos) && verifiedCentavos > 0;
  const verifiedBad = verified.trim() !== "" && !verifiedOk;

  function reset() {
    setMode("idle");
    setNote("");
    setVerified("");
    setError(null);
  }

  function submit(approve: boolean) {
    if (approve && !verifiedOk) return;
    setError(null);
    startTransition(async () => {
      const result = approve
        ? await reviewTopupAction(topupId, true, "", verifiedCentavos)
        : await reviewTopupAction(topupId, false, note);
      if (result.error) {
        setError(result.error);
        return;
      }
      reset();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      {mode === "idle" ? (
        <div className="flex gap-1.5">
          <Button size="sm" variant="outline" onClick={() => setMode("reject")}>
            <X aria-hidden />
            Reject
          </Button>
          <Button size="sm" onClick={() => setMode("approve")}>
            <Check aria-hidden />
            Approve
          </Button>
        </div>
      ) : mode === "approve" ? (
        <div className="flex w-60 flex-col gap-1.5 text-left">
          <p className="text-xs text-ink">
            The rider says <span className="font-semibold">{peso(amountCentavos)}</span> with reference{" "}
            <span className="font-mono font-semibold">{gcashReference ?? "—"}</span>. Find it in Norte&apos;s GCash history.
          </p>
          <label htmlFor={`${id}-verified`} className="text-xs font-semibold text-ink">
            Amount you see in Norte&apos;s GCash history (₱)
          </label>
          <input
            id={`${id}-verified`}
            autoFocus
            inputMode="decimal"
            value={verified}
            onChange={(e) => setVerified(e.target.value)}
            placeholder="e.g. 500"
            aria-invalid={verifiedBad ? true : undefined}
            className={fieldClass}
          />
          {verifiedBad ? (
            <p className="text-[11px] text-danger">Enter the amount in pesos, e.g. 500 or 250.50.</p>
          ) : null}
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="quiet" disabled={pending} onClick={reset}>
              Cancel
            </Button>
            <Button size="sm" disabled={!verifiedOk} loading={pending} onClick={() => submit(true)}>
              Approve
            </Button>
          </div>
        </div>
      ) : (
        <div className="w-60">
          <ReasonField
            value={note}
            onChange={setNote}
            label="Reason for rejecting this top-up"
            placeholder="e.g. No GCash payment with this reference"
            prompts={["No GCash payment with this reference.", "The amount doesn't match the payment.", "This reference was already used."]}
            minChars={CREDIT_REASON_MIN_CHARS}
            hint="The rider sees this."
          />
          <div className="mt-1.5 flex justify-end gap-1.5">
            <Button size="sm" variant="quiet" disabled={pending} onClick={reset}>
              Cancel
            </Button>
            <Button size="sm" variant="danger" disabled={!noteOk} loading={pending} onClick={() => submit(false)}>
              Reject
            </Button>
          </div>
        </div>
      )}
      {error ? (
        <p role="alert" className="max-w-60 text-right text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
