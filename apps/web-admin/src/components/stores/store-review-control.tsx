"use client";

import { CheckCircle2, EyeOff, GitMerge } from "lucide-react";
import { useId, useState } from "react";

import { reviewStoreAction } from "@/app/(admin)/stores/actions";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";
import type { AdminStoreRow } from "@/lib/admin/stores";

type Action = "list" | "hide" | "merge";

/**
 * Review a store (F2.7): list a customer's store for everyone, merge a duplicate into a listed store (its errands
 * move there), or hide it. `targets`: listed stores in the same zone to merge into.
 */
export function StoreReviewControl({
  store,
  targets,
  actions,
}: {
  store: AdminStoreRow;
  targets: AdminStoreRow[];
  /** Which buttons to show: a pending store gets all three, a listed one only Hide. */
  actions: Action[];
}) {
  const [open, setOpen] = useState<Action | null>(null);
  return (
    <>
      {actions.includes("list") ? (
        <Button size="sm" onClick={() => setOpen("list")}>
          <CheckCircle2 aria-hidden />
          List
        </Button>
      ) : null}
      {actions.includes("merge") && targets.length > 0 ? (
        <Button size="sm" variant="outline" onClick={() => setOpen("merge")}>
          <GitMerge aria-hidden />
          Merge
        </Button>
      ) : null}
      {actions.includes("hide") ? (
        <Button size="sm" variant="dangerOutline" onClick={() => setOpen("hide")}>
          <EyeOff aria-hidden />
          Hide
        </Button>
      ) : null}
      {open ? <ReviewDialog store={store} targets={targets} action={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

const COPY: Record<Action, { title: string; submit: string; success: string; body: string }> = {
  list: {
    title: "List this store",
    submit: "List store",
    success: "Store listed. Every customer in the zone can pick it now.",
    body: "Check the name, the landmark and the pin first: once listed, every customer sees them.",
  },
  hide: {
    title: "Hide this store",
    submit: "Hide store",
    success: "Store hidden.",
    body: "Customers stop seeing it. Errands that already used it keep their store pin and name.",
  },
  merge: {
    title: "Merge into another store",
    submit: "Merge",
    success: "Merged. Its errands now point at the other store.",
    body: "Use this when a customer added a store that is already listed. It is hidden and its errands move over.",
  },
};

function ReviewDialog({
  store,
  targets,
  action,
  onClose,
}: {
  store: AdminStoreRow;
  targets: AdminStoreRow[];
  action: Action;
  onClose: () => void;
}) {
  const id = useId();
  const [into, setInto] = useState("");
  const copy = COPY[action];
  return (
    <FormDialog
      icon={action === "merge" ? <GitMerge /> : action === "hide" ? <EyeOff /> : <CheckCircle2 />}
      title={copy.title}
      description={store.name}
      submitLabel={copy.submit}
      tone={action === "hide" ? "danger" : "primary"}
      canSubmit={action !== "merge" || into !== ""}
      action={() => reviewStoreAction({ storeId: store.id, action, mergeInto: action === "merge" ? into : null })}
      success={copy.success}
      onClose={onClose}
    >
      <div className="grid gap-4">
        <p className="text-sm text-ink-muted">{copy.body}</p>
        {action === "merge" ? (
          <div>
            <label htmlFor={`${id}-into`} className={labelClass}>
              The listed store it duplicates
            </label>
            <select id={`${id}-into`} value={into} onChange={(e) => setInto(e.target.value)} className={inputClass}>
              <option value="">Choose…</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.note ? `${t.name} · ${t.note}` : t.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
    </FormDialog>
  );
}
