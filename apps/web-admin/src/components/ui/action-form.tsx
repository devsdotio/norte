"use client";

import { useRef, useState, useTransition } from "react";

/** Parts every admin form shares: field classes, the double-submit guard and the result line. */
export const inputClass =
  "h-10 w-full rounded-xl border border-field bg-surface-card px-3 text-sm text-ink outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info " +
  "focus:ring-4 focus:ring-info/15 aria-[invalid=true]:border-danger";
export const labelClass = "mb-1 block text-xs font-semibold text-ink";

export function useAction() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // `pending` lags a frame behind the click; the ref stops an Enter-key double submit (two codes, two expenses).
  const busy = useRef(false);
  function run(action: () => Promise<{ error?: string; code?: string }>, ok: (code?: string) => string) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    setDone(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.error) setError(result.error);
        else setDone(ok(result.code));
      } finally {
        busy.current = false;
      }
    });
  }
  return { pending, error, done, run };
}

export function Feedback({ error, done }: { error: string | null; done: string | null }) {
  return (
    <>
      {done ? (
        <p role="status" className="text-xs font-medium text-success">
          {done}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </>
  );
}
