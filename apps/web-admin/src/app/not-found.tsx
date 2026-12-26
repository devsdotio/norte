import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { buttonClass } from "@/components/ui/button";
import { LogoMark } from "@/components/ui/logo-mark";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface p-6">
      <LogoMark decorative className="h-10" />
      <h1 className="text-title text-ink">Page not found</h1>
      <p className="text-sm text-ink-muted">The link may be old, or the page moved.</p>
      <Link href="/" className={buttonClass("primary")}>
        <ArrowLeft aria-hidden />
        Back to overview
      </Link>
    </div>
  );
}