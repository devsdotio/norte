"use client";

import { CheckCircle2 } from "lucide-react";
import { useId, useState, useTransition } from "react";

import type { ErrandActionResult } from "@/app/(admin)/errands/actions";
import { Button } from "@/components/ui/button";

const NOTE_MAX = 500;

const fieldClass =
  "w-full rounded-xl border border-transparent bg-surface-muted px-2.5 py-2 text-xs text-ink shadow-well outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none " +
  "focus:ring-4 focus:ring-info/15";

/** Close one report (a wrong pin, a chat message) with an optional note. */
export function ReportReviewControl({
  reportId,
  action,
  placeholder,
}: {
  reportId: string;
  action: (reportId: string, note: string) => Promise<ErrandActionResult>;
  placeholder: string;
}) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setNote("");
    setError(null);
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await action(reportId, note);
      if (result.error) {
        setError(result.error);
        return;
      }
      close();
    });
  }

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <CheckCircle2 aria-hidden />
        Mark reviewed
      </Button>
    );
  }

  return (
    <div className="flex w-60 flex-col items-stretch gap-1.5 text-left">
      <label htmlFor={`${id}-note`} className="text-xs font-semibold text-ink">
        What did you do? (optional)
      </label>
      <textarea
        id={`${id}-note`}
        autoFocus
        rows={2}
        value={note}
        maxLength={NOTE_MAX}
        onChange={(e) => setNote(e.target.value)}
        placeholder={placeholder}
        className={`${fieldClass} resize-y`}
      />
      <p className="text-[11px] leading-snug text-ink-muted">Only admins see this note.</p>
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="quiet" disabled={pending} onClick={close}>
          Cancel
        </Button>
        <Button size="sm" loading={pending} onClick={submit}>
          Save
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-right text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
