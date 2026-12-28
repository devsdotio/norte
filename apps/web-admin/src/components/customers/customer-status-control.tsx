"use client";

import { Ban, RotateCcw } from "lucide-react";
import { useState } from "react";

import { reinstateCustomerAction, suspendCustomerAction } from "@/app/(admin)/customers/actions";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/modal";
import { ReasonField } from "@/components/ui/reason-field";
import { CUSTOMER_SUSPEND_REASON_MIN_CHARS, type CustomerStatus } from "@/lib/admin/customer-row";

type Props = { customerId: string; name: string; status: CustomerStatus };

/**
 * Suspend / reinstate one customer (F1.2, `admin_set_customer_status`).
 * Mirrors RiderStatusControl: suspending needs a reason, which the server
 * checks again and logs in `customer_status_events`.
 */
export function CustomerStatusControl(props: Props) {
  const [open, setOpen] = useState(false);
  const suspended = props.status === "suspended";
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
          description="They can order again right away."
          submitLabel="Reinstate customer"
          action={() => reinstateCustomerAction(props.customerId)}
          success={`${props.name} can order again.`}
          onClose={close}
        />
      ) : (
        <SuspendDialog {...props} onClose={close} />
      )}
    </>
  );
}

function SuspendDialog({ customerId, name, onClose }: Props & { onClose: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <FormDialog
      icon={<Ban />}
      title={`Suspend ${name}?`}
      description="They can't order until you reinstate them. Their orders still waiting for a rider are cancelled; an order a rider already accepted carries on, so cancel it on Errands if needed."
      submitLabel="Suspend customer"
      tone="danger"
      canSubmit={reason.trim().length >= CUSTOMER_SUSPEND_REASON_MIN_CHARS}
      action={() => suspendCustomerAction(customerId, reason)}
      success={`${name} is suspended.`}
      onClose={onClose}
    >
      <ReasonField
        value={reason}
        onChange={setReason}
        label="Reason for suspending this customer"
        placeholder="What happened?"
        prompts={["Repeated no-shows at the door.", "Fake or prank orders.", "Abusive messages to a rider."]}
        minChars={CUSTOMER_SUSPEND_REASON_MIN_CHARS}
        hint="Only admins see this."
      />
    </FormDialog>
  );
}
