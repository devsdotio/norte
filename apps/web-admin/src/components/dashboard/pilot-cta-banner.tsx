import Link from "next/link";
import { Bike } from "lucide-react";

export function PilotCtaBanner() {
  return (
    <div className="flex flex-col items-start justify-between gap-4 rounded-3xl bg-gradient-to-r from-brand-graphite to-brand-blue p-6 text-white shadow-card lg:flex-row lg:items-center">
      <div className="flex items-start gap-4">
        <div className="rounded-2xl bg-white/15 p-3">
          <Bike className="h-8 w-8" />
        </div>
        <div>
          <p className="font-display text-lg font-extrabold tracking-[-0.03em]">Run the Bogo pilot from one place</p>
          <p className="mt-1 max-w-xl text-sm text-white/85">
            Approve riders, watch live errands, and resolve float disputes — wired to Supabase next.
          </p>
        </div>
      </div>
      <Link
        href="/kyc"
        className="shrink-0 rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-brand-blue"
      >
        Open KYC queue →
      </Link>
    </div>
  );
}