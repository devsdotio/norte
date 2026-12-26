"use client";

import { CircleAlert, X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, useTransition } from "react";

import { Button, type ButtonVariant } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

/*
 * Dialogs change or confirm something; sheets (from the right) show the details of one row.
 * Both are the browser's own <dialog>: focus stays inside, Esc closes, and it sits above every table.
 * Mount one only while it is open, so what was typed is gone the next time.
 */

/** The tile that says what a dialog or sheet is about. Pass `<Icon />` elements: a server page can't pass the icon itself. */
const TILE = { info: "bg-info-soft text-info-ink", danger: "bg-danger-soft text-danger" } as const;

const WIDTH = { md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" } as const;

export function Modal({
  icon,
  tone = "info",
  title,
  description,
  side = false,
  size = "md",
  busy = false,
  onClose,
  onSubmit,
  footer,
  children,
}: {
  /** An `<Icon />`, or an `<Avatar />` when it is about a person. */
  icon?: React.ReactNode;
  tone?: keyof typeof TILE;
  title: string;
  description?: React.ReactNode;
  /** A sheet at the right edge instead of a centred dialog. */
  side?: boolean;
  size?: keyof typeof WIDTH;
  /** Something is being saved: Esc and Close wait, so its result is always seen. */
  busy?: boolean;
  onClose: () => void;
  /** Makes the body and footer one form. */
  onSubmit?: (event: React.FormEvent) => void;
  footer?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const Shell = onSubmit ? "form" : "div";

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    // Start at the step heading or in the first field; on its own the browser picks the Close button.
    dialog.querySelector<HTMLElement>("[data-step-heading], [data-modal-body] :is(input, select, textarea)")?.focus();
    // close(), not only unmounting, gives focus back to the button that opened it.
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-description` : undefined}
      // React also passes on these events from a dialog opened inside this one: act on our own only.
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClose={(event) => {
        if (event.target !== event.currentTarget || event.currentTarget.open) return;
        // A second Esc closes a dialog whatever onCancel says.
        if (busy) event.currentTarget.showModal();
        else onClose();
      }}
      // Clicking beside a sheet closes it. A dialog stays: a stray click must not lose what was typed.
      onMouseDown={(event) => {
        if (side && !busy && event.target === event.currentTarget) onClose();
      }}
      className={cn(
        // Reset what a table cell would hand down.
        "whitespace-normal p-0 text-left font-sans text-sm font-normal text-ink",
        "w-full flex-col overflow-hidden bg-surface-card backdrop:bg-graphite/50 open:flex",
        WIDTH[size],
        side
          ? "my-0 ml-auto mr-0 h-dvh max-h-none animate-slide-in sm:rounded-l-3xl"
          : "m-auto max-h-[calc(100dvh-2rem)] animate-scale-in rounded-3xl max-sm:w-[calc(100%-2rem)]",
      )}
    >
      <header className="flex items-start gap-3.5 border-b border-line px-6 py-4">
        {icon ? (
          <span
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl [&>svg]:h-5 [&>svg]:w-5",
              TILE[tone],
            )}
          >
            {icon}
          </span>
        ) : null}
        <div className="min-w-0 flex-1 self-center">
          <h2 id={`${id}-title`} className="break-words text-section text-ink">
            {title}
          </h2>
          {description ? (
            <div id={`${id}-description`} className="mt-1 text-sm text-ink-muted">
              {description}
            </div>
          ) : null}
        </div>
        <Button size="sm" variant="quiet" className="-mr-2 px-2" aria-label="Close" disabled={busy} onClick={onClose}>
          <X aria-hidden />
        </Button>
      </header>
      <Shell onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <div data-modal-body className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 empty:hidden">
          {children}
        </div>
        {footer ? (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-4">{footer}</footer>
        ) : null}
      </Shell>
    </dialog>
  );
}

export type ActionResult = { error?: string; code?: string };

/** A dialog that saves something: closes with a toast when it worked, stays open with the reason when it didn't. */
export function FormDialog({
  icon,
  title,
  description,
  size,
  submitLabel,
  cancelLabel = "Cancel",
  tone = "primary",
  canSubmit = true,
  problem,
  action,
  success,
  onClose,
  children,
}: {
  /** An `<Icon />` for what this does; red when the button is. */
  icon: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  size?: keyof typeof WIDTH;
  submitLabel: string;
  cancelLabel?: string;
  tone?: ButtonVariant;
  canSubmit?: boolean;
  /** Why it can't be saved yet, beside the buttons. */
  problem?: string | null;
  action: () => Promise<ActionResult>;
  success: string | ((result: ActionResult) => string);
  onClose: () => void;
  children?: React.ReactNode;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // `pending` lags a frame behind the click; the ref stops a double submit (two codes, two expenses).
  const busy = useRef(false);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy.current || !canSubmit) return;
    busy.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.error) {
          setError(result.error);
          return;
        }
        toast(typeof success === "string" ? success : success(result));
        onClose();
      } catch {
        // The answer never arrived, so it may have been saved.
        setError("We lost the connection. Reload the page to see whether this was saved before you try again.");
      } finally {
        busy.current = false;
      }
    });
  }

  return (
    <Modal
      icon={icon}
      tone={tone === "danger" ? "danger" : "info"}
      title={title}
      description={description}
      size={size}
      busy={pending}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          {problem ? <p className="mr-auto text-xs text-ink-muted">{problem}</p> : null}
          <Button variant="quiet" disabled={pending} onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button type="submit" variant={tone} disabled={!canSubmit} loading={pending}>
            {submitLabel}
          </Button>
        </>
      }
    >
      {children}
      {error ? (
        <p
          role="alert"
          className="mt-4 flex gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-sm font-medium text-danger first:mt-0"
        >
          <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </p>
      ) : null}
    </Modal>
  );
}

/**
 * The first cell of a row: its text opens the sheet, and so does a click anywhere else on the row
 * (the button is stretched over it; see `tableBody`). Other links and buttons in the row stay on top.
 */
export function DetailsSheet({
  trigger,
  icon,
  title,
  description,
  footer,
  children,
}: {
  trigger: React.ReactNode;
  icon: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="block text-left after:absolute after:inset-0 after:content-['']"
      >
        {trigger}
      </button>
      {open ? (
        <Modal side icon={icon} title={title} description={description} footer={footer} onClose={() => setOpen(false)}>
          {children}
        </Modal>
      ) : null}
    </>
  );
}

/** A small button that opens a sheet, for details that aren't one table row. */
export function DetailsButton({
  icon,
  label,
  title,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  title: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="quiet" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {icon}
        {label}
      </Button>
      {open ? (
        <Modal side icon={icon} title={title} onClose={() => setOpen(false)}>
          {children}
        </Modal>
      ) : null}
    </>
  );
}
