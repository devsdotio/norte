"use client";

import { Pencil, Wallet } from "lucide-react";
import { useId, useState } from "react";

import { savePaymentSettingsAction } from "@/app/(admin)/topups/actions";
import { pesoInputToCentavos } from "@/components/credit/money";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import type { PaymentSettings } from "@/lib/admin/credit";

import { minutesInput, paymentSettingsProblem } from "./payment-settings";

function pesos(centavos: number): string {
  return Number.isInteger(centavos / 100) ? String(centavos / 100) : (centavos / 100).toFixed(2);
}

/**
 * Norte's GCash account for rider top-ups, the credit limits (ADR-028), and how riders can top up (F6.3): Pay with
 * paying online through PayMongo, manual GCash, and how long an online checkout stays open.
 */
export function PaymentSettingsControl({ initial }: { initial: PaymentSettings }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" aria-label="Edit rider top-ups" onClick={() => setOpen(true)}>
        <Pencil aria-hidden />
        Edit
      </Button>
      {open ? <PaymentSettingsDialog initial={initial} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PaymentSettingsDialog({ initial, onClose }: { initial: PaymentSettings; onClose: () => void }) {
  const id = useId();
  const [name, setName] = useState(initial.gcashAccountName ?? "");
  const [number, setNumber] = useState(initial.gcashNumber ?? "");
  const [minOnline, setMinOnline] = useState(pesos(initial.minOnlineCreditCentavos));
  const [topupMin, setTopupMin] = useState(pesos(initial.topupMinCentavos));
  const [topupMax, setTopupMax] = useState(pesos(initial.topupMaxCentavos));
  const [onlineOn, setOnlineOn] = useState(initial.onlineTopupsEnabled);
  const [manualOn, setManualOn] = useState(initial.manualTopupsEnabled);
  const [expiry, setExpiry] = useState(String(initial.onlinePaymentExpiryMinutes));

  const input = {
    gcashAccountName: name,
    gcashNumber: number,
    minOnlineCreditCentavos: pesoInputToCentavos(minOnline),
    topupMinCentavos: pesoInputToCentavos(topupMin),
    topupMaxCentavos: pesoInputToCentavos(topupMax),
    onlineTopupsEnabled: onlineOn,
    manualTopupsEnabled: manualOn,
    onlinePaymentExpiryMinutes: minutesInput(expiry),
  };
  const problem = paymentSettingsProblem(input);

  function field(
    key: string,
    label: string,
    value: string,
    set: (value: string) => void,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) {
    return (
      <div>
        <label htmlFor={`${id}-${key}`} className={labelClass}>
          {label}
        </label>
        <input
          id={`${id}-${key}`}
          value={value}
          onChange={(e) => set(e.target.value)}
          className={inputClass}
          {...props}
        />
      </div>
    );
  }

  function toggle(key: string, label: string, hint: string, checked: boolean, set: (value: boolean) => void) {
    return (
      <label htmlFor={`${id}-${key}`} className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-surface-muted p-3">
        <input
          id={`${id}-${key}`}
          type="checkbox"
          checked={checked}
          onChange={(e) => set(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-info"
        />
        <span>
          <span className="block text-xs font-semibold text-ink">{label}</span>
          <span className="block text-xs text-ink-muted">{hint}</span>
        </span>
      </label>
    );
  }

  return (
    <FormDialog
      size="lg"
      icon={<Wallet />}
      title="Rider top-ups"
      submitLabel="Save"
      canSubmit={problem === null}
      problem={problem}
      action={() => savePaymentSettingsAction(input)}
      success="Saved."
      onClose={onClose}
    >
      <div className="grid gap-5">
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold text-ink">Norte&apos;s GCash account</legend>
          {field("name", "Account name", name, setName, { placeholder: "As it shows in GCash", autoComplete: "off" })}
          {field("number", "GCash number", number, setNumber, {
            placeholder: "09XXXXXXXXX",
            inputMode: "numeric",
            autoComplete: "off",
          })}
          <p className="text-xs text-ink-muted sm:col-span-2">
            Riders see this in the app when they top up. Leave both empty to close top-ups.
          </p>
        </fieldset>

        <fieldset className="grid gap-3 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-semibold text-ink">Credit limits (₱)</legend>
          {field("min-online", "Needed to go online", minOnline, setMinOnline, { inputMode: "decimal", placeholder: "e.g. 200" })}
          {field("topup-min", "Smallest top-up", topupMin, setTopupMin, { inputMode: "decimal", placeholder: "e.g. 100" })}
          {field("topup-max", "Largest top-up", topupMax, setTopupMax, { inputMode: "decimal", placeholder: "e.g. 5000" })}
          <p className="text-xs text-ink-muted sm:col-span-3">
            Raising the minimum doesn&apos;t take riders offline; it applies the next time they go online.
          </p>
        </fieldset>

        <fieldset className="grid gap-3 sm:grid-cols-3">
          <legend className="mb-2 text-sm font-semibold text-ink">How riders top up</legend>
          {toggle("online", "Pay online (PayMongo)", "GCash, Maya or QR Ph. Credit is added once Norte confirms the payment.", onlineOn, setOnlineOn)}
          {toggle("manual", "Manual GCash", "Riders send GCash and type the reference; you approve.", manualOn, setManualOn)}
          {field("expiry", "Online checkout expiry (minutes)", expiry, setExpiry, { inputMode: "numeric", placeholder: "e.g. 30" })}
          <p className="text-xs text-ink-muted sm:col-span-3">
            Expiry is 10 to 1,440 minutes and applies to new payments.{" "}
            {!onlineOn && !manualOn ? "With both off, riders can't top up." : null}
          </p>
        </fieldset>
      </div>
    </FormDialog>
  );
}
