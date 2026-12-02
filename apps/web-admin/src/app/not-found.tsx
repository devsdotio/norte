import Link from "next/link";

import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface p-6">
      <h1 className="text-title text-ink">Page not found</h1>
      <p className="text-sm text-ink-muted">The link may be old, or the page moved.</p>
      <Link href="/" className={buttonClass("primary")}>
        Back to dashboard
      </Link>
    </div>
  );
}