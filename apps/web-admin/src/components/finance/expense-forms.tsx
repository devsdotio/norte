"use client";

import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL } from "@norte/shared";
import { Ban, Plus, ReceiptText } from "lucide-react";
import { useId, useState } from "react";

import { addExpenseAction, voidExpenseAction } from "@/app/(admin)/finance/actions";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import { ReasonField } from "@/components/ui/reason-field";
import {
  monthLabel,
  parseExpenseForm,
  signedPeso,
  VOID_EXPENSE_MIN_CHARS,
  type ExpenseForm as ExpenseFormValues,
} from "@/lib/admin/finance-rows";

type AddProps = { today: string; initialDate: string };

/** Add one expense. */
export function AddExpenseControl(props: AddProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        Add expense
      </Button>
      {open ? <AddDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function AddDialog({ today, initialDate, onClose }: AddProps & { onClose: () => void }) {
  const id = useId();
  const [form, setForm] = useState<ExpenseFormValues>({
    spentOn: initialDate, amountPhp: "", category: "", payee: "", note: "",
  });
  const parsed = parseExpenseForm(form);
  const set = (key: keyof ExpenseFormValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <FormDialog
      icon={<ReceiptText />}
      title="Add an expense"
      description="Vouchers and payment provider fees are added automatically. Don't enter them here."
      submitLabel="Save expense"
      canSubmit={parsed.expense != null}
      problem={form.amountPhp.trim() !== "" ? parsed.error : null}
      action={() => addExpenseAction(form)}
      success={
        parsed.expense
          ? `Added ${signedPeso(parsed.expense.amountCentavos)} to ${monthLabel(parsed.expense.spentOn)}.`
          : "Expense added."
      }
      onClose={onClose}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-d`} className={labelClass}>Date paid</label>
          <input id={`${id}-d`} type="date" min="2020-01-01" max={today} value={form.spentOn}
            onChange={set("spentOn")} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-a`} className={labelClass}>Amount (₱)</label>
          <input id={`${id}-a`} inputMode="decimal" placeholder="1,250.00" value={form.amountPhp}
            onChange={set("amountPhp")} className={inputClass} autoComplete="off" />
        </div>
        <div>
          <label htmlFor={`${id}-c`} className={labelClass}>Category</label>
          <select id={`${id}-c`} value={form.category} onChange={set("category")} className={inputClass}>
            <option value="">Choose one</option>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{EXPENSE_CATEGORY_LABEL[c]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-p`} className={labelClass}>Paid to</label>
          <input id={`${id}-p`} placeholder="Supabase" maxLength={120} value={form.payee}
            onChange={set("payee")} className={inputClass} autoComplete="off" />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-n`} className={labelClass}>Note (optional)</label>
          <input id={`${id}-n`} placeholder="Pro plan, December" maxLength={500} value={form.note}
            onChange={set("note")} className={inputClass} autoComplete="off" />
        </div>
      </div>
    </FormDialog>
  );
}

type VoidProps = { id: string; summary: string };

/** Void one expense. It stays in the list, marked, and stops counting. */
export function VoidExpenseControl(props: VoidProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="dangerOutline" onClick={() => setOpen(true)}>
        <Ban aria-hidden />
        Void
      </Button>
      {open ? <VoidDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function VoidDialog({ id, summary, onClose }: VoidProps & { onClose: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <FormDialog
      icon={<Ban />}
      title="Void this expense?"
      description={
        <>
          <span className="font-semibold text-ink">{summary}</span>
          <br />
          It stays in the list, marked, and stops counting.
        </>
      }
      submitLabel="Void expense"
      tone="danger"
      canSubmit={reason.trim().length >= VOID_EXPENSE_MIN_CHARS}
      action={() => voidExpenseAction(id, reason.trim())}
      success="Expense voided."
      onClose={onClose}
    >
      <ReasonField value={reason} onChange={setReason} label="Reason for voiding this expense"
        placeholder="Why is it voided?" minChars={VOID_EXPENSE_MIN_CHARS}
        prompts={["Entered by mistake.", "Wrong amount.", "Entered twice."]} />
    </FormDialog>
  );
}
