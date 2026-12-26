"use client";

import { Save } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { saveCustomerTrustSettingsAction } from "@/app/(admin)/customers/actions";
import { pesoInputToCentavos } from "@/components/credit/money";
import { Button } from "@/components/ui/button";
import type { AdminCustomerTrustSettings } from "@/lib/admin/credit";

const inputClass =
  "h-10 w-full rounded-xl border border-field bg-surface-card px-3 text-sm text-ink outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info " +
  "focus:ring-4 focus:ring-info/15 aria-[invalid=true]:border-danger";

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
export function CustomerTrustForm({ initial }: { initial: AdminCustomerTrustSettings }) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [cap, setCap] = useState(pesos(initial.goodsCapCentavos));
  const [until, setUntil] = useState(String(initial.untilDelivered));
  const [pins, setPins] = useState(String(initial.wrongPinFlagReports));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const input: AdminCustomerTrustSettings = {
    goodsCapCentavos: pesoInputToCentavos(cap),
    untilDelivered: wholeNumber(until),
    wrongPinFlagReports: wholeNumber(pins),
  };
  const problem = problemWith(input);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (problem) return;
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await saveCustomerTrustSettingsAction(input);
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
    inputMode: "decimal" | "numeric",
    placeholder: string,
  ) {
    return (
      <div>
        <label htmlFor={`${id}-${key}`} className="mb-1 block text-xs font-semibold text-ink">
          {label}
        </label>
        <input
          id={`${id}-${key}`}
          value={value}
          inputMode={inputMode}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => {
            set(e.target.value);
            setSaved(false);
          }}
          className={inputClass}
        />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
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
