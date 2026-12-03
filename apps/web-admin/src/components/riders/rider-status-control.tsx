"use client";

import { KYC_REJECTION_NOTE_MIN_CHARS } from "@norte/shared";
import { Ban, RotateCcw } from "lucide-react";
import { useState, useTransition } from "react";

import { reinstateRiderAction, suspendRiderAction } from "@/app/(admin)/kyc/actions";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";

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
    <div className="flex flex-col items-end gap-1.5">
      {suspended ? (
        <Button
          size="sm"
          variant="outline"
          loading={pending}
          onClick={() => run(() => reinstateRiderAction(riderId))}
        >
          <RotateCcw aria-hidden />
          Reinstate
        </Button>
      ) : suspending ? (
        <div className="w-56">
          <ReasonField
            value={note}
            onChange={setNote}
            label="Reason for suspending this rider"
            placeholder="Why is this rider suspended?"
            minChars={KYC_REJECTION_NOTE_MIN_CHARS}
            hint="The rider goes offline and sees this."
          />
          <div className="mt-1.5 flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="quiet"
              disabled={pending}
              onClick={() => {
                setSuspending(false);
                setNote("");
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={!noteOk}
              loading={pending}
              onClick={() => run(() => suspendRiderAction(riderId, note))}
            >
              Suspend rider
            </Button>
          </div>
        </div>
      ) : (
        <Button size="sm" variant="dangerOutline" disabled={pending} onClick={() => setSuspending(true)}>
          <Ban aria-hidden />
          Suspend
        </Button>
      )}
      {error ? (
        <p role="alert" className="max-w-[14rem] text-right text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
