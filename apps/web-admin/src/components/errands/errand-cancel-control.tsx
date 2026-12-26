"use client";

import { OPS_CANCEL_NOTE_MAX_CHARS, OPS_CANCEL_NOTE_MIN_CHARS } from "@norte/shared";
import { XCircle } from "lucide-react";
import { useState } from "react";

import { cancelErrandAction } from "@/app/(admin)/errands/actions";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/modal";
import { ReasonField } from "@/components/ui/reason-field";

type Props = {
  errandId: string;
  /** Which errand it is, in words: "Maria Santos · Bogo Public Market". */
  summary: string;
};

/**
 * Cancel one open errand (F7.4, `admin_cancel_errand`) — e.g. a rider who stopped
 * answering after the customer could no longer cancel. Needs a reason, which the
 * customer and rider can see; the rider's reserved float is released.
 */
export function ErrandCancelControl(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="dangerOutline" onClick={() => setOpen(true)}>
        <XCircle aria-hidden />
        Cancel
      </Button>
      {open ? <CancelDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CancelDialog({ errandId, summary, onClose }: Props & { onClose: () => void }) {
  const [note, setNote] = useState("");
  const length = note.trim().length;
  return (
    <FormDialog
      icon={<XCircle />}
      title="Cancel this errand?"
      description={
        <>
          <span className="font-semibold text-ink">{summary}</span>
          <br />
          This can&apos;t be undone. If the rider already paid for goods, the errand moves to To settle.
        </>
      }
      submitLabel="Cancel errand"
      cancelLabel="Keep errand"
      tone="danger"
      canSubmit={length >= OPS_CANCEL_NOTE_MIN_CHARS && length <= OPS_CANCEL_NOTE_MAX_CHARS}
      problem={length > OPS_CANCEL_NOTE_MAX_CHARS ? `Keep the reason under ${OPS_CANCEL_NOTE_MAX_CHARS} characters.` : null}
      action={() => cancelErrandAction(errandId, note)}
      success="Errand cancelled."
      onClose={onClose}
    >
      <ReasonField
        value={note}
        onChange={setNote}
        label="Reason for cancelling this errand"
        placeholder="e.g. Rider not answering for 40 min; customer refunded"
        prompts={["The rider stopped answering.", "The customer asked Norte to cancel.", "The store is closed or out of stock."]}
        minChars={OPS_CANCEL_NOTE_MIN_CHARS}
        hint="The customer and rider can see this."
      />
    </FormDialog>
  );
}
