"use client";

import { CREDIT_REASON_MIN_CHARS } from "@norte/shared";
import { Check, Scale } from "lucide-react";
import { useState } from "react";

import { resolveReconciliationItemAction } from "@/app/(admin)/topups/actions";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/modal";
import { ReasonField } from "@/components/ui/reason-field";

type Props = { itemId: string; finding: string };

/** F6.3 — mark one reconciliation finding as handled, with a note (10+ characters) of what was done. */
export function ReconciliationResolveControl(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Check aria-hidden />
        Resolve
      </Button>
      {open ? <ResolveDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ResolveDialog({ itemId, finding, onClose }: Props & { onClose: () => void }) {
  const [note, setNote] = useState("");
  return (
    <FormDialog
      icon={<Scale />}
      title="Resolve this finding?"
      description={
        <>
          <span className="font-semibold text-ink">{finding}</span>
          <br />
          This only records what you did. It doesn&apos;t change any credit.
        </>
      }
      submitLabel="Resolve"
      canSubmit={note.trim().length >= CREDIT_REASON_MIN_CHARS}
      action={() => resolveReconciliationItemAction(itemId, note)}
      success="Finding resolved."
      onClose={onClose}
    >
      <ReasonField
        value={note}
        onChange={setNote}
        label="What was done about this finding"
        placeholder="e.g. Credited by hand on the Riders page"
        minChars={CREDIT_REASON_MIN_CHARS}
        hint="Kept with the finding."
      />
    </FormDialog>
  );
}
