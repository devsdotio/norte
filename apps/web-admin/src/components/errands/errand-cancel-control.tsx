"use client";

import { OPS_CANCEL_NOTE_MAX_CHARS, OPS_CANCEL_NOTE_MIN_CHARS } from "@norte/shared";
import { XCircle } from "lucide-react";
import { useState, useTransition } from "react";

import { cancelErrandAction } from "@/app/(admin)/errands/actions";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";

/**
 * Cancel one open errand (F7.4, `admin_cancel_errand`) — e.g. a rider who stopped
 * answering after the customer could no longer cancel. Needs a reason, which the
 * customer and rider can see; the rider's reserved float is released.
 */
export function ErrandCancelControl({ errandId }: { errandId: string }) {
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const length = note.trim().length;
  const noteOk = length >= OPS_CANCEL_NOTE_MIN_CHARS && length <= OPS_CANCEL_NOTE_MAX_CHARS;

  function close() {
    setOpen(false);
    setNote("");
    setError(null);
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await cancelErrandAction(errandId, note);
      if (result.error) {
        setError(result.error);
        return;
      }
      close();
    });
  }

  if (!open) {
    return (
      <Button size="sm" variant="dangerOutline" onClick={() => setOpen(true)}>
        <XCircle aria-hidden />
        Cancel
      </Button>
    );
  }

  return (
    <div className="flex w-60 flex-col items-end gap-1.5">
      <ReasonField
        value={note}
        onChange={setNote}
        label="Reason for cancelling this errand"
        placeholder="e.g. Rider not answering for 40 min; customer refunded"
        prompts={["The rider stopped answering.", "The customer asked Norte to cancel.", "The store is closed or out of stock."]}
        minChars={OPS_CANCEL_NOTE_MIN_CHARS}
        hint="The customer and rider can see this. If the rider already paid for goods, the errand moves to To settle."
      />
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="quiet" disabled={pending} onClick={close}>
          Keep errand
        </Button>
        <Button size="sm" variant="danger" disabled={!noteOk} loading={pending} onClick={submit}>
          Cancel errand
        </Button>
      </div>
      {error ? (
        <p role="alert" className="max-w-[15rem] text-right text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
