"use client";

import { CREDIT_REASON_MIN_CHARS } from "@norte/shared";
import { Check, X } from "lucide-react";
import { useState } from "react";

import { resolveTopupReviewAction } from "@/app/(admin)/topups/actions";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/ui/modal";
import { ReasonField } from "@/components/ui/reason-field";

import { peso } from "./money";

type Props = { topupId: string; riderName: string; paidAmountCentavos: number | null; canCredit: boolean };

/**
 * F6.3 — a PayMongo payment in review: credit the paid amount, or close it without credit. Both need a note
 * (10+ characters) kept with the top-up. Only a PHP payment whose reference is this top-up's can be credited here;
 * anything else is closed and corrected with a credit adjustment on the Riders page. The server checks the same.
 */
export function TopupResolveControl(props: Props) {
  const [credit, setCredit] = useState<boolean | null>(null);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setCredit(false)}>
        <X aria-hidden />
        Close
      </Button>
      {props.canCredit ? (
        <Button size="sm" onClick={() => setCredit(true)}>
          <Check aria-hidden />
          Credit
        </Button>
      ) : null}
      {credit === null ? null : <ResolveDialog {...props} credit={credit} onClose={() => setCredit(null)} />}
    </>
  );
}

function ResolveDialog({
  topupId,
  riderName,
  paidAmountCentavos,
  canCredit,
  credit,
  onClose,
}: Props & { credit: boolean; onClose: () => void }) {
  const [note, setNote] = useState("");
  return (
    <FormDialog
      icon={credit ? <Check /> : <X />}
      title={credit ? `Credit ${riderName}?` : "Close without credit?"}
      description={
        credit
          ? paidAmountCentavos === null
            ? undefined
            : `Adds ${peso(paidAmountCentavos)}, the amount PayMongo says was paid.`
          : canCredit
            ? `${riderName} gets nothing from this payment.`
            : `This payment can't be credited as it is. Close it with a note, then adjust ${riderName}'s credit on the Riders page.`
      }
      submitLabel={credit ? "Credit" : "Close without credit"}
      tone={credit ? "primary" : "danger"}
      canSubmit={note.trim().length >= CREDIT_REASON_MIN_CHARS}
      action={() => resolveTopupReviewAction(topupId, credit, note)}
      success={credit ? `Credit added for ${riderName}.` : "Payment closed without credit."}
      onClose={onClose}
    >
      <ReasonField
        value={note}
        onChange={setNote}
        label={credit ? "Note for crediting this payment" : "Note for closing without credit"}
        placeholder={credit ? "e.g. Checked in PayMongo: rider paid ₱600" : "e.g. Paid in another currency, adjusted by hand"}
        minChars={CREDIT_REASON_MIN_CHARS}
        hint="Kept with the top-up."
      />
    </FormDialog>
  );
}
