"use client";

import { PHASE1_BOGO } from "@norte/shared";
import { BadgePercent, Pencil } from "lucide-react";
import { useId, useState } from "react";

import { setRideDiscountAction } from "@/app/(admin)/settings/actions";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import { RIDE_DISCOUNT_PERMILLE_MAX, parsePercentToPermille, permilleToPercentText } from "@/lib/admin/ride-limits";

/** The law behind the passenger discount, shown with the setting. */
export const RIDE_DISCOUNT_LAW_NOTE =
  "Seniors (RA 9994), persons with disability (RA 10754) and students (RA 11314) get this off their own fare.";

/**
 * F4.5 — the senior / PWD / student discount on one passenger's ride fare, for every zone
 * (`payment_settings.ride_discount_permille`, `admin_set_ride_discount`).
 */
export function RideDiscountControl({ initialPermille }: { initialPermille: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" aria-label="Edit passenger discount" onClick={() => setOpen(true)}>
        <Pencil aria-hidden />
        Edit
      </Button>
      {open ? <RideDiscountDialog initialPermille={initialPermille} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function RideDiscountDialog({ initialPermille, onClose }: { initialPermille: number; onClose: () => void }) {
  const id = useId();
  const [text, setText] = useState(String(initialPermille / 10));
  const parsed = parsePercentToPermille(text, RIDE_DISCOUNT_PERMILLE_MAX);
  const problem = "error" in parsed ? parsed.error : null;

  return (
    <FormDialog
      icon={<BadgePercent />}
      title="Passenger discount"
      submitLabel="Save"
      canSubmit={problem === null}
      problem={problem}
      action={async () => ("error" in parsed ? { error: parsed.error } : setRideDiscountAction(parsed.permille))}
      success="Saved."
      onClose={onClose}
    >
      <div className="grid gap-4">
        <div>
          <label htmlFor={`${id}-discount`} className={labelClass}>
            Discount (%)
          </label>
          <input
            id={`${id}-discount`}
            inputMode="decimal"
            value={text}
            autoComplete="off"
            aria-invalid={problem != null}
            onChange={(e) => setText(e.target.value)}
            className={inputClass}
          />
        </div>
        <p className="text-xs text-ink-muted">
          {RIDE_DISCOUNT_LAW_NOTE} The law sets {permilleToPercentText(PHASE1_BOGO.rideDiscountPermilleDefault)}; change
          it only if the law changes.
        </p>
      </div>
    </FormDialog>
  );
}
