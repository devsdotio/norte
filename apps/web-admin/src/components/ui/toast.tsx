"use client";

import { CheckCircle2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const SHOWN_MS = 6000;

let show: ((text: string) => void) | null = null;

/** Says that something was saved, after its dialog has closed. Works from any client component. */
export function toast(text: string) {
  show?.(text);
}

/** Mounted once, in the admin shell. A popover, so it also shows above an open sheet. */
export function Toaster() {
  const ref = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState<{ text: string } | null>(null);

  useEffect(() => {
    show = (text) => setMessage({ text });
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    if (!message) return;
    const popover = ref.current;
    popover?.showPopover();
    const timer = setTimeout(() => setMessage(null), SHOWN_MS);
    return () => {
      clearTimeout(timer);
      popover?.hidePopover();
    };
  }, [message]);

  return (
    <div
      ref={ref}
      popover="manual"
      role="status"
      className="inset-x-0 bottom-6 top-auto mx-auto mb-0 mt-0 w-fit max-w-sm animate-rise-in items-start gap-2.5 rounded-2xl bg-graphite px-4 py-3 text-sm font-medium text-graphite-fg [&:popover-open]:flex"
    >
      {message ? (
        <>
          <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          {message.text}
        </>
      ) : null}
    </div>
  );
}
