"use client";

import { Card, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const tabs = ["In transit", "Awaiting rider", "Completed"] as const;

export function MapOverview() {
  return (
    <Card className="relative min-h-[320px] overflow-hidden lg:col-span-2">
      <MapCardHeader />
      <div
        className="relative mt-4 h-[240px] overflow-hidden rounded-2xl bg-gradient-to-b from-slate-100 to-slate-200/80"
        aria-hidden
      >
        <svg className="absolute inset-0 h-full w-full opacity-40" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#94a3b8" strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid)" />
        </svg>
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 240">
          <path
            d="M 60 180 Q 120 40 200 100 T 340 60"
            fill="none"
            stroke="#1D4ED8"
            strokeWidth="3"
            strokeDasharray="8 6"
            strokeLinecap="round"
          />
          <circle cx="60" cy="180" r="10" fill="#14B8A6" stroke="white" strokeWidth="2" />
          <circle cx="200" cy="100" r="8" fill="#F59E0B" stroke="white" strokeWidth="2" />
          <circle cx="340" cy="60" r="10" fill="#EF4444" stroke="white" strokeWidth="2" />
        </svg>
        <div className="absolute bottom-3 left-3 rounded-xl bg-white/90 px-3 py-2 text-xs shadow-soft backdrop-blur">
          <p className="font-semibold text-brand-navy">Live errands map</p>
          <p className="text-slate-500">Maps provider TBD (ADR-003)</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        <StatPill label="Active errands" value="12" />
        <StatPill label="Online riders" value="8" />
        <StatPill label="Avg. confirm" value="4 min" />
      </div>
    </Card>
  );
}

function StatPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-muted/80 px-3 py-2">
      <p className="text-[10px] text-slate-500">{label}</p>
      <p className="text-sm font-bold text-brand-navy">{value}</p>
    </div>
  );
}

function MapCardHeader() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <CardTitle>Operations map</CardTitle>
      <ResourceTabs />
    </div>
  );
}

function ResourceTabs() {
  return (
    <div className="flex rounded-xl bg-surface-muted p-1 text-xs font-medium">
      {tabs.map((tab, i) => (
        <button
          key={tab}
          type="button"
          className={cn(
            "rounded-lg px-3 py-1.5 transition-colors",
            i === 0 ? "bg-white text-brand-cobalt shadow-sm" : "text-slate-600",
          )}
        >
          {tab}
        </button>
      ))}
    </div>
  );
}