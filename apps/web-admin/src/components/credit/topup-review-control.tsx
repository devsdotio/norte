"use client";

import { CREDIT_REASON_MIN_CHARS } from "@norte/shared";
import { Banknote, Check, Hash, X } from "lucide-react";
import { useId, useState } from "react";

import { reviewTopupAction } from "@/app/(admin)/topups/actions";
import { Button } from "@/components/ui/button";
import { KeyFacts } from "@/components/ui/details";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import { ReasonField } from "@/components/ui/reason-field";

import { peso, pesoInputToCentavos } from "./money";

type Props = {
  topupId: string;
  riderName: string;
  amountCentavos: number;
  /** Always set on a manual top-up; null only if the row isn't one. */
  gcashReference: string | null;
};

/**
 * Approve or reject one manual top-up. Approving asks for the amount ops sees
 * in Norte's GCash history (it adds real credit, and the server checks it
 * equals the rider's amount); rejecting needs a reason the rider sees.
 */
export function TopupReviewControl(props: Props) {
  const [open, setOpen] = useState<"approve" | "reject" | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen("reject")}>
        <X aria-hidden />
        Reject
      </Button>
      <Button size="sm" onClick={() => setOpen("approve")}>
        <Check aria-hidden />
        Approve
      </Button>
      {open === "approve" ? <ApproveDialog {...props} onClose={close} /> : null}
      {open === "reject" ? <RejectDialog {...props} onClose={close} /> : null}
    </>
  );
}

function Claimed({ riderName, amountCentavos, gcashReference }: Props) {
  return (
    <KeyFacts
      className="mb-5"
      items={[
        { icon: Banknote, label: "They entered", value: peso(amountCentavos), note: `by ${riderName}` },
        {
          icon: Hash,
          label: "GCash reference",
          value: <span className="font-mono text-base">{gcashReference ?? "—"}</span>,
          note: "look for this number",
        },
      ]}
    />
  );
}

function ApproveDialog({ onClose, ...props }: Props & { onClose: () => void }) {
  const id = useId();
  const [verified, setVerified] = useState("");
  const verifiedCentavos = pesoInputToCentavos(verified);
  const ok = Number.isFinite(verifiedCentavos) && verifiedCentavos > 0;
  const bad = verified.trim() !== "" && !ok;
  return (
    <FormDialog
      icon={<Check />}
      title="Approve this top-up?"
      description="Find the payment in Norte's GCash history first. Approving adds the credit at once."
      submitLabel="Approve"
      canSubmit={ok}
      action={() => reviewTopupAction(props.topupId, true, "", verifiedCentavos)}
      success={`${peso(props.amountCentavos)} credit added for ${props.riderName}.`}
      onClose={onClose}
    >
      <Claimed {...props} />
      <label htmlFor={id} className={labelClass}>
        Amount you see in Norte&apos;s GCash history (₱)
      </label>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        value={verified}
        onChange={(e) => setVerified(e.target.value)}
        placeholder="e.g. 500"
        aria-invalid={bad ? true : undefined}
        aria-describedby={bad ? `${id}-problem` : undefined}
        className={inputClass}
      />
      {bad ? (
        <p id={`${id}-problem`} className="mt-1 text-xs text-danger">
          Enter the amount in pesos, e.g. 500 or 250.50.
        </p>
      ) : null}
    </FormDialog>
  );
}

function RejectDialog({ onClose, ...props }: Props & { onClose: () => void }) {
  const [note, setNote] = useState("");
  return (
    <FormDialog
      icon={<X />}
      title="Reject this top-up?"
      description="No credit is added."
      submitLabel="Reject"
      tone="danger"
      canSubmit={note.trim().length >= CREDIT_REASON_MIN_CHARS}
      action={() => reviewTopupAction(props.topupId, false, note)}
      success="Top-up rejected."
      onClose={onClose}
    >
      <Claimed {...props} />
      <ReasonField
        value={note}
        onChange={setNote}
        label="Reason for rejecting this top-up"
        placeholder="e.g. No GCash payment with this reference"
        prompts={["No GCash payment with this reference.", "The amount doesn't match the payment.", "This reference was already used."]}
        minChars={CREDIT_REASON_MIN_CHARS}
        hint="The rider sees this."
      />
    </FormDialog>
  );
}
