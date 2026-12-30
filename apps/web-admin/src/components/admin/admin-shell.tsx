import { Suspense } from "react";

import { Toaster } from "@/components/ui/toast";

import { NavPendingProvider, PendingMain } from "./navigation-pending";
import { Sidebar } from "./sidebar";
import { SidebarNav } from "./sidebar-nav";

export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <NavPendingProvider>
      <div className="flex min-h-screen gap-3 bg-surface lg:gap-4">
        <a
          href="#main"
          className="sr-only z-40 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-fg focus:not-sr-only focus:absolute focus:left-2 focus:top-2"
        >
          Skip to content
        </a>
        <Suspense fallback={<Sidebar />}>
          <SidebarNav />
        </Suspense>
        <PendingMain>{children}</PendingMain>
        <Toaster />
      </div>
    </NavPendingProvider>
  );
}
