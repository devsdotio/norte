"use client";

import { supportContactProblem, type SupportContact } from "@norte/shared";
import { Save } from "lucide-react";
import { useId, useState, useTransition } from "react";

import { saveSupportContactAction } from "@/app/(admin)/settings/actions";
import { Button } from "@/components/ui/button";

const inputClass =
  "h-10 w-full rounded-xl border border-transparent bg-surface-muted px-3 text-sm text-ink shadow-well outline-none " +
  "transition duration-fast placeholder:text-ink-subtle focus:border-info focus:bg-surface-card focus:shadow-none " +
  "focus:ring-4 focus:ring-info/15 aria-[invalid=true]:border-danger";

/** F7.4 — the support phone and Facebook link the app shows as "Contact Norte" buttons. Blank clears a value. */
export function SupportContactForm({ initial }: { initial: SupportContact }) {
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [phone, setPhone] = useState(initial.phone ?? "");
  const [facebookUrl, setFacebookUrl] = useState(initial.facebookUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const input = { phone, facebookUrl };
  const problem = supportContactProblem(input);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (problem) return;
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const result = await saveSupportContactAction(input);
      if (result.error) {
        setError(result.error);
        return;
      }
      setSaved(true);
    });
  }

  function field(key: string, label: string, value: string, set: (value: string) => void, placeholder: string, type: "tel" | "url") {
    return (
      <div>
        <label htmlFor={`${id}-${key}`} className="mb-1 block text-xs font-semibold text-ink">
          {label}
        </label>
        <input
          id={`${id}-${key}`}
          type={type}
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => {
            set(e.target.value);
            setSaved(false);
          }}
          className={inputClass}
        />
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Support contact</legend>
        {field("phone", "Support phone", phone, setPhone, "09171234567", "tel")}
        {field("facebook", "Facebook page or Messenger link", facebookUrl, setFacebookUrl, "https://m.me/…", "url")}
        <p className="text-xs text-ink-muted sm:col-span-2">
          Shown in the app wherever people are told to contact Norte, including before they sign in. Leave a field blank
          to hide that button; with both blank, no button shows.
        </p>
      </fieldset>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {problem ? <p className="text-xs text-ink-muted">{problem}</p> : null}
        {saved ? (
          <p role="status" className="text-xs font-medium text-success">
            Saved.
          </p>
        ) : null}
        <Button type="submit" disabled={problem !== null} loading={pending}>
          <Save aria-hidden />
          Save
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-right text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}
