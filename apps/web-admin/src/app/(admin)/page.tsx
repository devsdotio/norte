import { AdminHeader } from "@/components/admin/header";
import { AlertsPanel } from "@/components/dashboard/alerts-panel";
import { DeliveryPerformance } from "@/components/dashboard/delivery-performance";
import { ErrandDetailCard } from "@/components/dashboard/errand-detail-card";
import { MapOverview } from "@/components/dashboard/map-overview";
import { MessagesPanel } from "@/components/dashboard/messages-panel";
import { PilotCtaBanner } from "@/components/dashboard/pilot-cta-banner";
import { StatusDistribution } from "@/components/dashboard/status-distribution";

export default function DashboardPage() {
  return (
    <>
      <AdminHeader section="Dashboard" title="Operations overview" />
      <div className="grid gap-4 lg:grid-cols-3">
        <MapOverview />
        <AlertsPanel />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <ErrandDetailCard />
        <DeliveryPerformance />
        <StatusDistribution />
        <MessagesPanel />
      </div>
      <div className="mt-4">
        <PilotCtaBanner />
      </div>
    </>
  );
}