"use client";

import { RotateCw } from "lucide-react";

import { buttonClass } from "@/components/ui/button";
import { NorteArt } from "@/components/ui/norte-art";

/** Shown when a page crashes. A full reload also recovers a page whose code changed in a new release. */
export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  return (
    <div role="alert" className="flex min-h-[80vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <NorteArt name="offline" className="w-48" />
      <h1 className="text-title text-ink">This page didn&apos;t load</h1>
      <p className="max-w-sm text-sm text-ink-muted">
        Check your connection, then try again. If you were saving something, check whether it was saved first.
      </p>
      <button type="button" onClick={() => window.location.reload()} className={buttonClass("primary")}>
        <RotateCw aria-hidden />
        Try again
      </button>
      {error.digest ? <p className="text-xs text-ink-muted">Error code: {error.digest}</p> : null}
    </div>
  );
}
