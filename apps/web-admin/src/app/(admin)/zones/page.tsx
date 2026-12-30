import { PHASE1_BOGO } from "@norte/shared";
import { MapPinned, Percent, Power } from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { Notice } from "@/components/ui/notice";
import { ZoneRidesCard } from "@/components/rides/zone-rides-card";
import { ZonesWorkspace, type ZoneWorkspaceItem } from "@/components/zones/zones-workspace";
import { fetchZoneFares, type ZoneFares } from "@/lib/admin/fares";
import { fetchZoneRides, type ZoneRide } from "@/lib/admin/rides";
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

  // Passenger rides (F4.1/F4.5) load on their own, so a missing ride migration doesn't hide the zones.
  let rides = new Map<string, ZoneRide[]>();
  let ridesError: string | null = null;
  if (!loadError && rows.length > 0) {
    try {
      const lists = await Promise.all(rows.map((row) => fetchZoneRides(row.id)));
      rides = new Map(rows.map((row, i) => [row.id, lists[i] ?? []]));
    } catch (e) {
      ridesError = friendlyAdminError(e, "We couldn't load the passenger ride settings. Refresh the page to try again.");
    }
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

      {loadError ? null : ridesError ? (
        <Notice tone="danger" title="Couldn't load passenger rides" className="mt-4">
          {ridesError}
        </Notice>
      ) : (
        rows.map((row) => {
          const list = rides.get(row.id);
          return list ? <ZoneRidesCard key={row.id} zoneId={row.id} zoneName={row.name} rides={list} /> : null;
        })
      )}
    </>
  );
}
