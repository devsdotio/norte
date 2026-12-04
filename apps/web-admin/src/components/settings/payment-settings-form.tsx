"use client";

import { Save } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { savePaymentSettingsAction } from "@/app/(admin)/topups/actions";
import { pesoInputToCentavos } from "@/components/credit/money";
import { Button } from "@/components/ui/button";
import type { PaymentSettings } from "@/lib/admin/credit";

import { paymentSettingsProblem } from "./payment-settings";

const inputClass =
  "h-10 w-full rounded-xl border border-transparent bg-surface-muted px-3 text-sm text-ink shadow-well outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none " +
  "focus:ring-4 focus:ring-info/15 aria-[invalid=true]:border-danger";

function pesos(centavos: number): string {
  return Number.isInteger(centavos / 100) ? String(centavos / 100) : (centavos / 100).toFixed(2);
}

/** Norte's GCash account for rider top-ups and the credit limits (ADR-028). */
export function PaymentSettingsForm({ initial }: { initial: PaymentSettings }) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(initial.gcashAccountName ?? "");
  const [number, setNumber] = useState(initial.gcashNumber ?? "");
  const [minOnline, setMinOnline] = useState(pesos(initial.minOnlineCreditCentavos));
  const [topupMin, setTopupMin] = useState(pesos(initial.topupMinCentavos));
  const [topupMax, setTopupMax] = useState(pesos(initial.topupMaxCentavos));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const input = {
    gcashAccountName: name,
    gcashNumber: number,
    minOnlineCreditCentavos: pesoInputToCentavos(minOnline),
    topupMinCentavos: pesoInputToCentavos(topupMin),
    topupMaxCentavos: pesoInputToCentavos(topupMax),
  };
  const problem = paymentSettingsProblem(input);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (problem) return;
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await savePaymentSettingsAction(input);
      if (result.error) {
        setError(result.error);
        return;
      }
      setSaved(true);
    });
  }

  function field(
    key: string,
    label: string,
    value: string,
    set: (value: string) => void,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) {
    return (
      <div>
        <label htmlFor={`${id}-${key}`} className="mb-1 block text-xs font-semibold text-ink">
          {label}
        </label>
        <input
          id={`${id}-${key}`}
          value={value}
          onChange={(e) => {
            set(e.target.value);
            setSaved(false);
          }}
          className={inputClass}
          {...props}
        />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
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
        {field("min-online", "Needed to go online", minOnline, setMinOnline, { inputMode: "decimal" })}
        {field("topup-min", "Smallest top-up", topupMin, setTopupMin, { inputMode: "decimal" })}
        {field("topup-max", "Largest top-up", topupMax, setTopupMax, { inputMode: "decimal" })}
        <p className="text-xs text-ink-muted sm:col-span-3">
          Raising the minimum doesn&apos;t take riders offline; it applies the next time they go online.
        </p>
      </fieldset>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {problem ? <p className="text-xs text-ink-muted">{problem}</p> : null}
        {saved ? (
          <p role="status" className="text-xs font-medium text-success">
            Saved.
          </p>
        ) : null}
        <Button type="submit" disabled={problem !== null} loading={pending}>
          <Save aria-hidden />
          Save
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-right text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}
