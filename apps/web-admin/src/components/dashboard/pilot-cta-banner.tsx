import Link from "next/link";
import { ArrowRight, Bike } from "lucide-react";

import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/*
 * Electric Blue block, like the mobile sign-in hero, so it doesn't compete
 * with the graphite page header above it.
 */
export function PilotCtaBanner({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "relative flex flex-col items-start justify-between gap-5 overflow-hidden rounded-3xl bg-info bg-sheen-blue p-6 text-white shadow-header-blue lg:p-7",
        className,
      )}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-24 -right-16 h-64 w-64 rounded-full border-[28px] border-white/10"
      />
      <div className="relative flex items-start gap-4">
        <div className="rounded-2xl bg-white/15 p-3 text-white shadow-tile">
          <Bike aria-hidden className="h-7 w-7" />
        </div>
        <div>
          <p className="font-display text-xl font-extrabold tracking-[-0.03em]">Run the Bogo pilot from one place</p>
          <p className="mt-1.5 max-w-lg text-sm text-white/85">
            Approve riders, follow live errands, settle cancelled shopping and review top-ups. New rider
            applications wait in the KYC queue.
          </p>
        </div>
      </div>
      <Link href="/kyc" className={buttonClass("accent", "lg", "group relative shrink-0")}>
        Open KYC queue
        <ArrowRight aria-hidden className="transition-transform duration-fast group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}
