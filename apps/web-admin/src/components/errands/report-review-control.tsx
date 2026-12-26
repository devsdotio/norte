"use client";

import { CheckCircle2 } from "lucide-react";
import { useId, useState } from "react";

import type { ErrandActionResult } from "@/app/(admin)/errands/actions";
import { Button } from "@/components/ui/button";
import { labelClass, textareaClass } from "@/components/ui/field";
import { FormDialog } from "@/components/ui/modal";

const NOTE_MAX = 500;

type Props = {
  reportId: string;
  /** What is being closed, in words. */
  summary: string;
  action: (reportId: string, note: string) => Promise<ErrandActionResult>;
  placeholder: string;
};

/** Close one report (a wrong pin, a chat message) with an optional note. */
export function ReportReviewControl(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <CheckCircle2 aria-hidden />
        Mark reviewed
      </Button>
      {open ? <ReviewDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ReviewDialog({ reportId, summary, action, placeholder, onClose }: Props & { onClose: () => void }) {
  const id = useId();
  const [note, setNote] = useState("");
  return (
    <FormDialog
      icon={<CheckCircle2 />}
      title="Mark as reviewed?"
      description={
        <>
          <span className="font-semibold text-ink">{summary}</span>
          <br />
          It leaves this list. Do it once you&apos;ve followed up.
        </>
      }
      submitLabel="Mark reviewed"
      action={() => action(reportId, note)}
      success="Marked as reviewed."
      onClose={onClose}
    >
      <label htmlFor={id} className={labelClass}>
        What did you do? (optional)
      </label>
      <textarea
        id={id}
        rows={3}
        value={note}
        maxLength={NOTE_MAX}
        onChange={(e) => setNote(e.target.value)}
        placeholder={placeholder}
        className={textareaClass}
      />
      <p className="mt-1 text-xs text-ink-muted">Only admins see this note.</p>
    </FormDialog>
  );
}
