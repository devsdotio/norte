import { SidebarNav } from "./sidebar-nav";

export function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen gap-4 bg-surface p-4 lg:p-6">
      <SidebarNav />
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}