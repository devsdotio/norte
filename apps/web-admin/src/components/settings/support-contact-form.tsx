"use client";

import { supportContactProblem, type SupportContact } from "@norte/shared";
import { Headset, Pencil } from "lucide-react";
import { useId, useState } from "react";

import { saveSupportContactAction } from "@/app/(admin)/settings/actions";
import { Button } from "@/components/ui/button";
import { inputClass, labelClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";

/** F7.4 — the support phone and Facebook link the app shows as "Contact Norte" buttons. Blank clears a value. */
export function SupportContactControl({ initial }: { initial: SupportContact }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" aria-label="Edit support contact" onClick={() => setOpen(true)}>
        <Pencil aria-hidden />
        Edit
      </Button>
      {open ? <SupportContactDialog initial={initial} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SupportContactDialog({ initial, onClose }: { initial: SupportContact; onClose: () => void }) {
  const id = useId();
  const [phone, setPhone] = useState(initial.phone ?? "");
  const [facebookUrl, setFacebookUrl] = useState(initial.facebookUrl ?? "");

  const input = { phone, facebookUrl };
  const problem = supportContactProblem(input);

  function field(key: string, label: string, value: string, set: (value: string) => void, placeholder: string, type: "tel" | "url") {
    return (
      <div>
        <label htmlFor={`${id}-${key}`} className={labelClass}>
          {label}
        </label>
        <input
          id={`${id}-${key}`}
          type={type}
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => set(e.target.value)}
          className={inputClass}
        />
      </div>
    );
  }

  return (
    <FormDialog
      icon={<Headset />}
      title="Support contact"
      submitLabel="Save"
      canSubmit={problem === null}
      problem={problem}
      action={() => saveSupportContactAction(input)}
      success="Saved."
      onClose={onClose}
    >
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Support contact</legend>
        {field("phone", "Support phone", phone, setPhone, "09171234567", "tel")}
        {field("facebook", "Facebook page or Messenger link", facebookUrl, setFacebookUrl, "https://m.me/…", "url")}
        <p className="text-xs text-ink-muted sm:col-span-2">
          Shown in the app wherever people are told to contact Norte, including before they sign in. Leave a field blank
          to hide that button; with both blank, no button shows.
        </p>
      </fieldset>
    </FormDialog>
  );
}
