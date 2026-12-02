"use client";

import { KYC_REJECTION_NOTE_MIN_CHARS } from "@norte/shared";
import { Ban, Loader2, RotateCcw } from "lucide-react";
import { useState, useTransition } from "react";

import { reinstateRiderAction, suspendRiderAction } from "@/app/(admin)/kyc/actions";

/**
 * Suspend / reinstate one rider (F1.8, `admin_set_rider_status`). Suspending
 * forces the rider offline and needs a reason the rider sees; the server
 * enforces the same minimum length.
 */
export function RiderStatusControl({ riderId, kycStatus }: { riderId: string; kycStatus: string }) {
  const [pending, startTransition] = useTransition();
  const [suspending, setSuspending] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const suspended = kycStatus === "suspended";
  const noteOk = note.trim().length >= KYC_REJECTION_NOTE_MIN_CHARS;

  function run(action: () => Promise<{ error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) {
        setError(result.error);
        return;
      }
      setSuspending(false);
      setNote("");
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      {suspended ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => reinstateRiderAction(riderId))}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
          Reinstate
        </button>
      ) : suspending ? (
        <div className="w-56">
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={`Why is this rider suspended? (min ${KYC_REJECTION_NOTE_MIN_CHARS} characters)`}
            aria-label="Reason for suspending this rider"
            rows={3}
            className="w-full rounded-lg border border-slate-300 p-2 text-xs"
          />
          <p className="mt-1 text-[11px] leading-snug text-slate-500">
            The rider goes offline and sees this reason.
          </p>
          <div className="mt-1 flex justify-end gap-1">
            <button
              type="button"
              disabled={pending || !noteOk}
              onClick={() => run(() => suspendRiderAction(riderId, note))}
              className="inline-flex items-center gap-1 rounded-lg bg-danger px-2 py-1 text-xs font-semibold text-white disabled:opacity-50"
            >
              {pending ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              Suspend rider
            </button>
            <button
              type="button"
              onClick={() => {
                setSuspending(false);
                setNote("");
                setError(null);
              }}
              className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={pending}
          onClick={() => setSuspending(true)}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
        >
          <Ban className="h-3.5 w-3.5" />
          Suspend
        </button>
      )}
      {error ? (
        <p role="alert" className="max-w-[14rem] text-right text-xs text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
