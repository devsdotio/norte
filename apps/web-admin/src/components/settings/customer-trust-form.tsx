"use client";

import { Pencil, ShieldAlert } from "lucide-react";
import { useId, useState } from "react";

import { saveCustomerTrustSettingsAction } from "@/app/(admin)/customers/actions";
import { pesoInputToCentavos } from "@/components/credit/money";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import type { AdminCustomerTrustSettings } from "@/lib/admin/credit";

function pesos(centavos: number): string {
  return Number.isInteger(centavos / 100) ? String(centavos / 100) : (centavos / 100).toFixed(2);
}

function wholeNumber(input: string): number {
  return /^\d+$/.test(input.trim()) ? Number.parseInt(input.trim(), 10) : Number.NaN;
}

/** What is wrong with the form, or null. `admin_set_customer_trust_settings` checks the same ranges. */
function problemWith(input: AdminCustomerTrustSettings): string | null {
  if (!Number.isFinite(input.goodsCapCentavos) || input.goodsCapCentavos < 0) {
    return "Enter the new-customer limit in pesos, e.g. 300.";
  }
  if (!Number.isInteger(input.untilDelivered) || input.untilDelivered < 0 || input.untilDelivered > 50) {
    return "The number of delivered errands must be between 0 and 50.";
  }
  if (!Number.isInteger(input.wrongPinFlagReports) || input.wrongPinFlagReports < 1 || input.wrongPinFlagReports > 50) {
    return "The wrong-pin report count must be between 1 and 50.";
  }
  return null;
}

/** New-customer cash-on-delivery limit and the wrong-pin review flag (F1.2). */
export function CustomerTrustControl({ initial }: { initial: AdminCustomerTrustSettings }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" aria-label="Edit new customer limits" onClick={() => setOpen(true)}>
        <Pencil aria-hidden />
        Edit
      </Button>
      {open ? <CustomerTrustDialog initial={initial} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CustomerTrustDialog({ initial, onClose }: { initial: AdminCustomerTrustSettings; onClose: () => void }) {
  const id = useId();
  const [cap, setCap] = useState(pesos(initial.goodsCapCentavos));
  const [until, setUntil] = useState(String(initial.untilDelivered));
  const [pins, setPins] = useState(String(initial.wrongPinFlagReports));

  const input: AdminCustomerTrustSettings = {
    goodsCapCentavos: pesoInputToCentavos(cap),
    untilDelivered: wholeNumber(until),
    wrongPinFlagReports: wholeNumber(pins),
  };
  const problem = problemWith(input);

  function field(
    key: string,
    label: string,
    value: string,
    set: (value: string) => void,
    inputMode: "decimal" | "numeric",
    placeholder: string,
  ) {
    return (
      <div>
        <label htmlFor={`${id}-${key}`} className={labelClass}>
          {label}
        </label>
        <input
          id={`${id}-${key}`}
          value={value}
          inputMode={inputMode}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => set(e.target.value)}
          className={inputClass}
        />
      </div>
    );
  }

  return (
    <FormDialog
      size="lg"
      icon={<ShieldAlert />}
      title="New customers"
      submitLabel="Save"
      canSubmit={problem === null}
      problem={problem}
      action={() => saveCustomerTrustSettingsAction(input)}
      success="Saved."
      onClose={onClose}
    >
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="sr-only">New-customer limits</legend>
        {field("cap", "Cash-on-delivery item limit (₱)", cap, setCap, "decimal", "e.g. 300")}
        {field("until", "Until this many delivered errands", until, setUntil, "numeric", "e.g. 2")}
        {field("pins", "Wrong-pin reports before review", pins, setPins, "numeric", "e.g. 2")}
        <p className="text-xs text-ink-muted sm:col-span-3">
          A new customer can order items up to the limit with cash on delivery until they have this many delivered
          errands; above it they pay the store themselves. Customers with this many wrong-pin reports are flagged for
          review.
        </p>
      </fieldset>
    </FormDialog>
  );
}
