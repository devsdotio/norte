"use client";

import { centavosToPhp, parseHandoffCodeMin } from "@norte/shared";
import { Save } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { setHandoffCodeMinAction } from "@/app/(admin)/settings/actions";
import { Button } from "@/components/ui/button";

const inputClass =
  "h-10 w-full rounded-xl border border-transparent bg-surface-muted px-3 text-sm text-ink shadow-well outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none " +
  "focus:ring-4 focus:ring-info/15 aria-[invalid=true]:border-danger";

/**
 * ADR-050 (decided 2026-12-20): only high-value orders need the customer's 4-digit code at the door. Ops sets the
 * receipt amount; blank means no order needs it. Set it once riders and customers have the app build that shows it.
 */
export function HandoffCodeMinForm({ initialCentavos }: { initialCentavos: number | null }) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(initialCentavos == null ? "" : String(centavosToPhp(initialCentavos)));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const parsed = parseHandoffCodeMin(text);
  const problem = "error" in parsed ? parsed.error : null;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if ("error" in parsed) return;
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await setHandoffCodeMinAction(parsed.centavos);
      if (result.error) {
        setError(result.error);
        return;
      }
      setSaved(true);
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <div className="max-w-xs">
        <label htmlFor={`${id}-min`} className="mb-1 block text-xs font-semibold text-ink">
          Ask for the code when the receipt is at least (₱)
        </label>
        <input
          id={`${id}-min`}
          inputMode="numeric"
          value={text}
          placeholder="Blank: never"
          autoComplete="off"
          aria-invalid={problem != null}
          onChange={(e) => {
            setText(e.target.value);
            setSaved(false);
          }}
          className={inputClass}
        />
      </div>
      <p className="text-xs text-ink-muted">
        {"centavos" in parsed && parsed.centavos != null
          ? "Rider-fronted Pabili orders from this amount complete only with the customer's code, or through \u201cCan't get the code?\u201d after 5 minutes at the door (Errands \u2192 Handoff review). Every other drop-off is \u201cI'm here\u201d, a photo and a swipe."
          : "No order asks for a code: every drop-off is \u201cI'm here\u201d, a photo and a swipe."}
      </p>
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
