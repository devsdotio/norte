"use client";

import { Ban, RotateCcw } from "lucide-react";
import { useOptimistic, useState, useTransition } from "react";

import { reinstateCustomerAction, suspendCustomerAction } from "@/app/(admin)/customers/actions";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";
import { CUSTOMER_SUSPEND_REASON_MIN_CHARS, type CustomerStatus } from "@/lib/admin/customer-row";

/**
 * Suspend / reinstate one customer (F1.2, `admin_set_customer_status`).
 * Mirrors RiderStatusControl: suspending needs a reason, which the server
 * checks again and logs in `customer_status_events`.
 */
export function CustomerStatusControl({ customerId, status: current }: { customerId: string; status: CustomerStatus }) {
  const [pending, startTransition] = useTransition();
  const [suspending, setSuspending] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Flip at once; settles on revalidate, rolls back if the action fails.
  const [status, setOptimisticStatus] = useOptimistic<CustomerStatus>(current);
  const suspended = status === "suspended";
  const reasonOk = reason.trim().length >= CUSTOMER_SUSPEND_REASON_MIN_CHARS;

  function run(next: CustomerStatus, action: () => Promise<{ error?: string }>) {
    setError(null);
    startTransition(async () => {
      setOptimisticStatus(next);
      setSuspending(false);
      const result = await action();
      if (result.error) {
        setError(result.error);
        if (next === "suspended") setSuspending(true);
        return;
      }
      setReason("");
    });
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      {suspended ? (
        <Button
          size="sm"
          variant="outline"
          loading={pending}
          onClick={() => run("active", () => reinstateCustomerAction(customerId))}
        >
          <RotateCcw aria-hidden />
          Reinstate
        </Button>
      ) : suspending ? (
        <div className="w-56">
          <ReasonField
            value={reason}
            onChange={setReason}
            label="Reason for suspending this customer"
            placeholder="Why is this customer suspended?"
            prompts={["Repeated no-shows at the door.", "Fake or prank orders.", "Abusive messages to a rider."]}
            minChars={CUSTOMER_SUSPEND_REASON_MIN_CHARS}
            hint="The customer can't order until reinstated. Only admins see the reason."
          />
          <div className="mt-1.5 flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="quiet"
              disabled={pending}
              onClick={() => {
                setSuspending(false);
                setReason("");
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={!reasonOk}
              loading={pending}
              onClick={() => run("suspended", () => suspendCustomerAction(customerId, reason))}
            >
              Suspend customer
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
