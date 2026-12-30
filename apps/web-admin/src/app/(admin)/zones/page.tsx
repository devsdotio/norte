import { PHASE1_BOGO } from "@norte/shared";
import { MapPinned, Percent, Power } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { Notice } from "@/components/ui/notice";
import { ZonesWorkspace, type ZoneWorkspaceItem } from "@/components/zones/zones-workspace";
import { fetchZoneFares, type ZoneFares } from "@/lib/admin/fares";
import { fetchZones, type ZoneListRow } from "@/lib/admin/zones";
import { friendlyAdminError } from "@/lib/friendly-error";

export const metadata = { title: "Zones & fares" };

export default async function ZonesPage() {
  let rows: ZoneListRow[] = [];
  let fares = new Map<string, ZoneFares>();
  let loadError: string | null = null;

  try {
    rows = await fetchZones();
    fares = await fetchZoneFares(rows.map((row) => row.id));
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the zones. Refresh the page to try again.");
  }

  const items: ZoneWorkspaceItem[] = rows.map((zone) => {
    const entry = fares.get(zone.id);
    return {
      zone,
      current: entry?.current ?? null,
      history: entry?.history ?? [],
    };
  });

  return (
    <>
      <AdminHeader
        section="Setup"
        title="Zones & fares"
        stats={
          loadError
            ? undefined
            : [
                { label: "Service zones", icon: MapPinned, value: String(rows.length), note: "Phase 1: Bogo only" },
                {
                  label: "Enabled",
                  icon: Power,
                  value: String(rows.filter((row) => row.enabled).length),
                  note: "taking errands",
                },
                {
                  label: "Commission",
                  icon: Percent,
                  value: `${Math.round(PHASE1_BOGO.commissionRateOnDelivery * 100)}%`,
                  note: "of each delivery fee",
                },
              ]
        }
      />

      {loadError ? (
        <Notice tone="danger" title="Couldn't load zones">
          {loadError}
        </Notice>
      ) : (
        <ZonesWorkspace items={items} />
      )}
    </>
  );
}
