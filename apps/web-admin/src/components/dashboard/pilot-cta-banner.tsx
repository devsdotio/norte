import Link from "next/link";
import { ArrowRight, Bike } from "lucide-react";

import { buttonClass } from "@/components/ui/button";

export function PilotCtaBanner() {
  return (
    <div className="flex flex-col items-start justify-between gap-4 rounded-3xl bg-graphite bg-sheen-dark p-6 text-white shadow-header lg:flex-row lg:items-center">
      <div className="flex items-start gap-4">
        <div className="rounded-2xl bg-graphite-raised p-3 text-accent shadow-tile">
          <Bike aria-hidden className="h-8 w-8" />
        </div>
        <div>
          <p className="font-display text-lg font-extrabold tracking-[-0.03em]">Run the Bogo pilot from one place</p>
          <p className="mt-1 max-w-xl text-sm text-graphite-fg">
            Approve riders, watch live errands, and resolve float disputes — wired to Supabase next.
          </p>
        </div>
      </div>
      <Link
        href="/kyc"
        className={buttonClass("accent", "lg", "group shrink-0")}
      >
        Open KYC queue
        <ArrowRight aria-hidden className="transition-transform duration-fast group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}