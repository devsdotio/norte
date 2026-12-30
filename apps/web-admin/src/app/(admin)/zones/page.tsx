import {
  centavosToPhp,
  describeFare,
  distanceBasisLabels,
  PHASE1_BOGO,
} from "@norte/shared";

import { AdminHeader } from "@/components/admin/header";
import { History, MapPinned, Percent, Power, ReceiptText } from "lucide-react";

import { when } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { Timeline } from "@/components/ui/details";
import { DetailsButton } from "@/components/ui/modal";
import { EmptyState, Notice } from "@/components/ui/notice";
import { TableCard, TableFrame, tableBody, tableHead } from "@/components/ui/table";
import { ZoneRidesCard } from "@/components/rides/zone-rides-card";
import { FareEditor } from "@/components/zones/fare-editor";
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
                { label: "Enabled", icon: Power, value: String(rows.filter((row) => row.enabled).length), note: "taking errands" },
                {
                  label: "Commission",
                  icon: Percent,
                  value: `${PHASE1_BOGO.commissionRateOnDelivery * 100}%`,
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
        <TableCard icon={MapPinned} title="Service zones" description="Where Norte takes errands. Each zone's fare is below.">
          {rows.length === 0 ? (
            <EmptyState icon={MapPinned} title="No service zones">
              Bogo isn&apos;t set up on this database yet. Ask the Norte developers to finish the setup.
            </EmptyState>
          ) : (
            <TableFrame minWidth={640} label="Service zones">
              <thead className={tableHead}>
                <tr>
                  <th>Zone</th>
                  <th>Municipality</th>
                  <th>Phase</th>
                  <th>Enabled</th>
                  <th>Fare</th>
                </tr>
              </thead>
              <tbody className={tableBody}>
                {rows.map((row) => {
                  const current = fares.get(row.id)?.current;
                  return (
                    <tr key={row.id}>
                      <td>
                        <span className="flex items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-info-soft text-info-ink">
                            <MapPinned aria-hidden className="h-4 w-4" />
                          </span>
                          <span>
                            <span className="block font-semibold">{row.name}</span>
                            <span className="block text-xs text-ink-muted">{row.slug}</span>
                          </span>
                        </span>
                      </td>
                      <td className="text-ink-muted">{row.municipalityCode}</td>
                      <td className="text-ink-muted">{row.phase}</td>
                      <td>
                        <Badge tone={row.enabled ? "success" : "neutral"}>
                          {row.enabled ? "Enabled" : "Disabled"}
                        </Badge>
                      </td>
                      <td className="font-semibold">
                        {current
                          ? describeFare(current.config)
                          : `₱${centavosToPhp(row.deliveryFeeCentavos).toLocaleString("en-PH")} flat`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableFrame>
          )}
        </TableCard>
      )}

      {rows.map((row) => {
        const zone = fares.get(row.id);
        if (loadError || !zone?.current) return null;
        return (
          <Card key={row.id} className="mt-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle icon={ReceiptText}>Fare: {row.name}</CardTitle>
                <p className="mt-1 text-xs text-ink-muted">
                  {describeFare(zone.current.config)} Distance:{" "}
                  {distanceBasisLabels[zone.current.config.distanceBasis].toLowerCase()}.
                </p>
              </div>
              <DetailsButton icon={<History />} label={`History (${zone.history.length})`} title={`Fare history: ${row.name}`}>
                <Timeline
                  items={zone.history.map((v, i) => ({
                    id: v.id,
                    title: (
                      <>
                        {describeFare(v.config)} {i === 0 ? <Badge tone="success">Current</Badge> : null}
                      </>
                    ),
                    when: `${when(v.createdAt)} · ${v.createdBy}`,
                    note: v.note,
                  }))}
                />
              </DetailsButton>
            </div>
            <div className="mt-5 border-t border-line pt-5">
              <FareEditor
                zoneId={row.id}
                zoneName={row.name}
                versionId={zone.current.id}
                initial={zone.current.config}
              />
            </div>
          </Card>
        );
      })}

      {ridesError ? (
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
