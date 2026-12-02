"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { adminNav, adminPilotTagline } from "@/config/navigation";
import { PHASE1_BOGO } from "@norte/shared";
import { LogOut, Package, Plus } from "lucide-react";
import { signOutAdmin } from "@/app/(admin)/auth-actions";

type SidebarProps = {
  displayName?: string;
  kycBadge?: number;
};

export function Sidebar({ displayName = "Admin", kycBadge }: SidebarProps) {
  const pathname = usePathname();

  return (
    <aside className="flex h-full w-[248px] shrink-0 flex-col rounded-3xl bg-surface-card p-4 shadow-card">
      <div className="mb-6 flex items-center gap-3 px-2 pt-2">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-brand-blue to-brand-graphite text-sm font-bold text-white">
          {displayName.slice(0, 1).toUpperCase()}
        </div>
        <div>
          <p className="text-xs text-slate-500">Hello,</p>
          <p className="font-display text-sm font-semibold text-brand-graphite">{displayName}</p>
        </div>
      </div>

      <nav className="flex flex-1 flex-col gap-1">
        {adminNav.map((item) => {
          const active = pathname === item.href;
          const Icon = item.icon;
          const badge =
            item.href === "/kyc" && kycBadge != null && kycBadge > 0
              ? kycBadge
              : item.badge;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-medium transition-colors",
                active
                  ? "bg-brand-blue text-white shadow-soft"
                  : "text-slate-600 hover:bg-surface-muted hover:text-brand-graphite",
              )}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={2} />
              <span className="flex-1">{item.label}</span>
              {badge != null && badge > 0 && (
                <span
                  className={cn(
                    "min-w-[1.25rem] rounded-full px-1.5 py-0.5 text-center text-[10px] font-bold",
                    active ? "bg-white/20 text-white" : "bg-service-pabili text-white",
                  )}
                >
                  {badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="mt-4 rounded-2xl bg-gradient-to-br from-brand-blue to-brand-graphite p-4 text-white shadow-soft">
        <div className="mb-3 flex items-center gap-2 text-xs font-medium opacity-90">
          <Package className="h-4 w-4" />
          Today&apos;s pilot
        </div>
        <ul className="space-y-1 text-[11px] opacity-95">
          <li>Zone: {PHASE1_BOGO.zoneSlug}</li>
          <li>Delivery base: ₱{PHASE1_BOGO.deliveryFeeBasePhp}</li>
          <li>Commission: {PHASE1_BOGO.commissionRateOnDelivery * 100}% on fee</li>
        </ul>
        <p className="mt-3 text-[10px] opacity-75">{adminPilotTagline}</p>
        <button
          type="button"
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2 text-xs font-semibold text-brand-blue"
        >
          New errand
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      <form action={signOutAdmin} className="mt-4">
        <button
          type="submit"
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-surface-muted bg-white py-2.5 text-sm font-medium text-slate-600 shadow-soft hover:bg-surface-muted"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </form>
    </aside>
  );
}