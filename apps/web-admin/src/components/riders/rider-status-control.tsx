"use client";

import { KYC_REJECTION_NOTE_MIN_CHARS } from "@norte/shared";
import { Ban, RotateCcw } from "lucide-react";
import { useState } from "react";

import { reinstateRiderAction, suspendRiderAction } from "@/app/(admin)/kyc/actions";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/modal";
import { ReasonField } from "@/components/ui/reason-field";

type Props = { riderId: string; name: string; kycStatus: string };

/**
 * Suspend / reinstate one rider (F1.8, `admin_set_rider_status`). Suspending
 * forces the rider offline and needs a reason the rider sees; the server
 * enforces the same minimum length.
 */
export function RiderStatusControl(props: Props) {
  const [open, setOpen] = useState(false);
  const suspended = props.kycStatus === "suspended";
  const close = () => setOpen(false);
  return (
    <>
      <Button size="sm" variant={suspended ? "outline" : "dangerOutline"} onClick={() => setOpen(true)}>
        {suspended ? <RotateCcw aria-hidden /> : <Ban aria-hidden />}
        {suspended ? "Reinstate" : "Suspend"}
      </Button>
      {!open ? null : suspended ? (
        <FormDialog
          icon={<RotateCcw />}
          title={`Reinstate ${props.name}?`}
          description="Their KYC goes back to approved and they can go online again."
          submitLabel="Reinstate rider"
          action={() => reinstateRiderAction(props.riderId)}
          success={`${props.name} can ride again.`}
          onClose={close}
        />
      ) : (
        <SuspendDialog {...props} onClose={close} />
      )}
    </>
  );
}

function SuspendDialog({ riderId, name, onClose }: Props & { onClose: () => void }) {
  const [note, setNote] = useState("");
  return (
    <FormDialog
      icon={<Ban />}
      title={`Suspend ${name}?`}
      description="They go offline now and can't take errands until you reinstate them."
      submitLabel="Suspend rider"
      tone="danger"
      canSubmit={note.trim().length >= KYC_REJECTION_NOTE_MIN_CHARS}
      action={() => suspendRiderAction(riderId, note)}
      success={`${name} is suspended.`}
      onClose={onClose}
    >
      <ReasonField
        value={note}
        onChange={setNote}
        label="Reason for suspending this rider"
        placeholder="What happened?"
        prompts={["Stopped answering during errands.", "Asked a customer for more than the fee.", "Unsafe or abusive behaviour."]}
        minChars={KYC_REJECTION_NOTE_MIN_CHARS}
        hint="The rider sees this."
      />
    </FormDialog>
  );
}
