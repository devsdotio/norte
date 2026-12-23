"use client";

import { CREDIT_REASON_MIN_CHARS } from "@norte/shared";
import { Check, X } from "lucide-react";
import { useState, useTransition } from "react";

import { resolveTopupReviewAction } from "@/app/(admin)/topups/actions";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";

import { peso } from "./money";

type Mode = "idle" | "credit" | "close";

/**
 * F6.3 — a Xendit payment in review: credit the paid amount, or close it without credit. Both need a note
 * (10+ characters) kept with the top-up. Only a PHP payment whose reference is this top-up's can be credited here;
 * anything else is closed and corrected with a credit adjustment on the Riders page. The server checks the same.
 */
export function TopupResolveControl({
  topupId,
  paidAmountCentavos,
  canCredit,
}: {
  topupId: string;
  paidAmountCentavos: number | null;
  canCredit: boolean;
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

  function submit(credit: boolean) {
    if (!noteOk) return;
    setError(null);
    startTransition(async () => {
      const result = await resolveTopupReviewAction(topupId, credit, note);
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
        <>
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" onClick={() => setMode("close")}>
              <X aria-hidden />
              Close
            </Button>
            {canCredit ? (
              <Button size="sm" onClick={() => setMode("credit")}>
                <Check aria-hidden />
                Credit
              </Button>
            ) : null}
          </div>
          {!canCredit ? (
            <p className="max-w-60 text-right text-[11px] text-ink-muted">
              Can&apos;t be credited as it is. Close it with a note, then adjust the rider&apos;s credit on the
              Riders page.
            </p>
          ) : null}
        </>
      ) : (
        <div className="w-64 text-left">
          {mode === "credit" && paidAmountCentavos !== null ? (
            <p className="mb-1.5 text-xs text-ink">
              Adds <span className="font-semibold">{peso(paidAmountCentavos)}</span>, the amount Xendit says was paid.
            </p>
          ) : null}
          <ReasonField
            value={note}
            onChange={setNote}
            label={mode === "credit" ? "Note for crediting this payment" : "Note for closing without credit"}
            placeholder={
              mode === "credit" ? "e.g. Checked in Xendit: rider paid ₱600" : "e.g. Paid in another currency, adjusted by hand"
            }
            minChars={CREDIT_REASON_MIN_CHARS}
            hint="Kept with the top-up."
          />
          <div className="mt-1.5 flex justify-end gap-1.5">
            <Button size="sm" variant="quiet" disabled={pending} onClick={reset}>
              Cancel
            </Button>
            {mode === "credit" ? (
              <Button size="sm" disabled={!noteOk} loading={pending} onClick={() => submit(true)}>
                Credit
              </Button>
            ) : (
              <Button size="sm" variant="danger" disabled={!noteOk} loading={pending} onClick={() => submit(false)}>
                Close without credit
              </Button>
            )}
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
