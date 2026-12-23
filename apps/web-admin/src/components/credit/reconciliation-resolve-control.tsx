"use client";

import { CREDIT_REASON_MIN_CHARS } from "@norte/shared";
import { Check } from "lucide-react";
import { useState, useTransition } from "react";

import { resolveReconciliationItemAction } from "@/app/(admin)/topups/actions";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";

/** F6.3 — mark one reconciliation finding as handled, with a note (10+ characters) of what was done. */
export function ReconciliationResolveControl({ itemId }: { itemId: string }) {
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const noteOk = note.trim().length >= CREDIT_REASON_MIN_CHARS;

  function reset() {
    setOpen(false);
    setNote("");
    setError(null);
  }

  function submit() {
    if (!noteOk) return;
    setError(null);
    startTransition(async () => {
      const result = await resolveReconciliationItemAction(itemId, note);
      if (result.error) {
        setError(result.error);
        return;
      }
      reset();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      {!open ? (
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Check aria-hidden />
          Resolve
        </Button>
      ) : (
        <div className="w-64 text-left">
          <ReasonField
            value={note}
            onChange={setNote}
            label="What was done about this finding"
            placeholder="e.g. Credited by hand on the Riders page"
            minChars={CREDIT_REASON_MIN_CHARS}
            hint="Kept with the finding."
          />
          <div className="mt-1.5 flex justify-end gap-1.5">
            <Button size="sm" variant="quiet" disabled={pending} onClick={reset}>
              Cancel
            </Button>
            <Button size="sm" disabled={!noteOk} loading={pending} onClick={submit}>
              Resolve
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
