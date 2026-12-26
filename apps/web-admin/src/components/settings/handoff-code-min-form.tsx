"use client";

import { centavosToPhp, parseHandoffCodeMin } from "@norte/shared";
import { KeyRound, Pencil } from "lucide-react";
import { useId, useState } from "react";

import { setHandoffCodeMinAction } from "@/app/(admin)/settings/actions";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";

/**
 * ADR-050 (decided 2026-12-20): only high-value orders need the customer's 4-digit code at the door. Ops sets the
 * receipt amount; blank means no order needs it. Set it once riders and customers have the app build that shows it.
 */
export function HandoffCodeMinControl({ initialCentavos }: { initialCentavos: number | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" aria-label="Edit handoff code" onClick={() => setOpen(true)}>
        <Pencil aria-hidden />
        Edit
      </Button>
      {open ? <HandoffCodeMinDialog initialCentavos={initialCentavos} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function HandoffCodeMinDialog({ initialCentavos, onClose }: { initialCentavos: number | null; onClose: () => void }) {
  const id = useId();
  const [text, setText] = useState(initialCentavos == null ? "" : String(centavosToPhp(initialCentavos)));

  const parsed = parseHandoffCodeMin(text);
  const problem = "error" in parsed ? parsed.error : null;

  return (
    <FormDialog
      icon={<KeyRound />}
      title="Handoff code"
      submitLabel="Save"
      canSubmit={problem === null}
      problem={problem}
      action={async () => ("error" in parsed ? { error: parsed.error } : setHandoffCodeMinAction(parsed.centavos))}
      success="Saved."
      onClose={onClose}
    >
      <div className="grid gap-5">
        <div>
          <label htmlFor={`${id}-min`} className={labelClass}>
            Ask for the code when the receipt is at least (₱)
          </label>
          <input
            id={`${id}-min`}
            inputMode="numeric"
            value={text}
            placeholder="Blank: never"
            autoComplete="off"
            aria-invalid={problem != null}
            onChange={(e) => setText(e.target.value)}
            className={inputClass}
          />
        </div>
        <p className="text-xs text-ink-muted">
          {"centavos" in parsed && parsed.centavos != null
            ? "Rider-fronted Pabili orders from this amount complete only with the customer's code, or through \u201cCan't get the code?\u201d after 5 minutes at the door (Errands \u2192 Handoffs). Every other drop-off is \u201cI'm here\u201d, a photo and a swipe."
            : "No order asks for a code: every drop-off is \u201cI'm here\u201d, a photo and a swipe."}
        </p>
      </div>
    </FormDialog>
  );
}
