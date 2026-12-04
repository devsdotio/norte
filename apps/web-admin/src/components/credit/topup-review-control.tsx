"use client";

import { CREDIT_REASON_MIN_CHARS } from "@norte/shared";
import { Check, X } from "lucide-react";
import { useState, useTransition } from "react";

import { reviewTopupAction } from "@/app/(admin)/topups/actions";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";

import { peso } from "./money";

type Mode = "idle" | "approve" | "reject";

/**
 * Approve or reject one top-up. Approving asks once more (it adds real
 * credit); rejecting needs a reason the rider sees.
 */
export function TopupReviewControl({
  topupId,
  amountCentavos,
  gcashReference,
}: {
  topupId: string;
  amountCentavos: number;
  gcashReference: string;
}) {
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<Mode>("idle");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const noteOk = note.trim().length >= CREDIT_REASON_MIN_CHARS;

  function reset() {
    setMode("idle");
    setNote("");
    setError(null);
  }

  function submit(approve: boolean) {
    setError(null);
    startTransition(async () => {
      const result = await reviewTopupAction(topupId, approve, approve ? "" : note);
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
        <div className="w-60 text-right">
          <p className="text-xs text-ink">
            Is <span className="font-semibold">{peso(amountCentavos)}</span> with reference{" "}
            <span className="font-mono font-semibold">{gcashReference}</span> in Norte&apos;s GCash history?
          </p>
          <div className="mt-1.5 flex justify-end gap-1.5">
            <Button size="sm" variant="quiet" disabled={pending} onClick={reset}>
              Cancel
            </Button>
            <Button size="sm" loading={pending} onClick={() => submit(true)}>
              Yes, add {peso(amountCentavos)}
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
