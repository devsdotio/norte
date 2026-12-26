"use client";

import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL } from "@norte/shared";
import { Plus } from "lucide-react";
import { useId, useState } from "react";

import { addExpenseAction, voidExpenseAction } from "@/app/(admin)/finance/actions";
import { Feedback, inputClass, labelClass, useAction } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { ReasonField } from "@/components/ui/reason-field";
import {
  monthLabel,
  parseExpenseForm,
  signedPeso,
  VOID_EXPENSE_MIN_CHARS,
  type ExpenseForm as ExpenseFormValues,
} from "@/lib/admin/finance-rows";

/** Add one expense. After a save the date and category stay, ready for the next receipt. */
export function ExpenseForm({ today, initialDate }: { today: string; initialDate: string }) {
  const id = useId();
  const [form, setForm] = useState<ExpenseFormValues>({
    spentOn: initialDate,
    amountPhp: "",
    category: "",
    payee: "",
    note: "",
  });
  const { pending, error, done, run } = useAction();
  const parsed = parseExpenseForm(form);
  const set =
    (key: keyof ExpenseFormValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));
  const amountTyped = form.amountPhp.trim() !== "";

  return (
    <form
      className="mt-4 rounded-xl border border-line bg-surface-lavender/50 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const expense = parsed.expense;
        if (!expense) return;
        run(
          () => addExpenseAction(form),
          () => {
            setForm((f) => ({ ...f, amountPhp: "", payee: "", note: "" }));
            return `Added ${signedPeso(expense.amountCentavos)} to ${monthLabel(expense.spentOn)}.`;
          },
        );
      }}
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-micro uppercase tracking-wider text-ink-muted">Record an expense</p>
        <p className="text-xs text-ink-muted">Date and category stay filled for faster batch entry.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <label htmlFor={`${id}-d`} className={labelClass}>
            Date paid
          </label>
          <input
            id={`${id}-d`}
            type="date"
            min="2020-01-01"
            max={today}
            value={form.spentOn}
            onChange={set("spentOn")}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor={`${id}-a`} className={labelClass}>
            Amount (₱)
          </label>
          <input
            id={`${id}-a`}
            inputMode="decimal"
            placeholder="1,250.00"
            value={form.amountPhp}
            onChange={set("amountPhp")}
            className={inputClass}
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor={`${id}-c`} className={labelClass}>
            Category
          </label>
          <select id={`${id}-c`} value={form.category} onChange={set("category")} className={inputClass}>
            <option value="">Choose one</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EXPENSE_CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-p`} className={labelClass}>
            Paid to
          </label>
          <input
            id={`${id}-p`}
            placeholder="Supabase"
            maxLength={120}
            value={form.payee}
            onChange={set("payee")}
            className={inputClass}
            autoComplete="off"
          />
        </div>
        <div className="sm:col-span-2 xl:col-span-4">
          <label htmlFor={`${id}-n`} className={labelClass}>
            Note (optional)
          </label>
          <input
            id={`${id}-n`}
            placeholder="Pro plan, December"
            maxLength={500}
            value={form.note}
            onChange={set("note")}
            className={inputClass}
            autoComplete="off"
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
        {amountTyped && parsed.error ? (
          <p role="status" className="text-xs text-ink-muted">
            {parsed.error}
          </p>
        ) : null}
        <Feedback error={error} done={done} />
        <Button type="submit" disabled={!parsed.expense} loading={pending}>
          <Plus aria-hidden />
          Add expense
        </Button>
      </div>
    </form>
  );
}

/** Void one expense. It stays in the list, marked, and stops counting. */
export function VoidExpenseControl({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, error, run } = useAction();
  if (!open) {
    return (
      <Button size="sm" variant="dangerOutline" onClick={() => setOpen(true)}>
        Void
      </Button>
    );
  }
  return (
    <div className="ml-auto flex w-56 flex-col items-end gap-1.5">
      <ReasonField
        value={reason}
        onChange={setReason}
        label="Reason for voiding this expense"
        placeholder="Why is it voided?"
        minChars={VOID_EXPENSE_MIN_CHARS}
        rows={2}
        prompts={["Entered by mistake.", "Wrong amount.", "Entered twice."]}
      />
      <div className="flex gap-2">
        <Button size="sm" variant="quiet" onClick={() => setOpen(false)} disabled={pending}>
          Keep
        </Button>
        <Button
          size="sm"
          variant="danger"
          disabled={reason.trim().length < VOID_EXPENSE_MIN_CHARS}
          loading={pending}
          onClick={() => run(() => voidExpenseAction(id, reason.trim()), () => "")}
        >
          Void expense
        </Button>
      </div>
      <Feedback error={error} done={null} />
    </div>
  );
}
