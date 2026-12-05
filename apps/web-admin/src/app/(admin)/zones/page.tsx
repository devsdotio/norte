import {
  centavosToPhp,
  computeDeliveryFeeCentavos,
  describeFare,
  distanceBasisLabels,
  PHASE1_BOGO,
} from "@norte/shared";

import { AdminHeader } from "@/components/admin/header";
import { MapPinned } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState, Notice } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
import { FareEditor } from "@/components/zones/fare-editor";
import { fetchZoneFares, type ZoneFares } from "@/lib/admin/fares";
import { fetchZones, type ZoneListRow } from "@/lib/admin/zones";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });

export default async function ZonesPage() {
  let rows: ZoneListRow[] = [];
  let fares = new Map<string, ZoneFares>();
  let loadError: string | null = null;

  try {
    rows = await fetchZones();
    fares = await fetchZoneFares(rows.map((row) => row.id));
  } catch (e) {
    loadError =
      e instanceof Error
        ? e.message
        : "Could not load zones. Check SUPABASE_SERVICE_ROLE_KEY in .env.local.";
  }

  return (
    <>
      <AdminHeader
        section="Config"
        title="Zones & fares"
        stats={
          loadError
            ? undefined
            : [
                { label: "Service zones", value: String(rows.length), note: "Phase 1: Bogo only" },
                { label: "Enabled", value: String(rows.filter((row) => row.enabled).length), note: "taking errands" },
                {
                  label: "Commission",
                  value: `${PHASE1_BOGO.commissionRateOnDelivery * 100}%`,
                  note: "of each delivery fee",
                },
              ]
        }
      />

      <Card>
        <CardTitle className="mb-1">Service zones</CardTitle>
        <p className="mb-4 text-xs text-ink-muted">
          Platform commission is {PHASE1_BOGO.commissionRateOnDelivery * 100}% of each delivery fee.
          Fares are set per zone below.
        </p>

        {loadError ? (
          <Notice tone="danger" title="Couldn't load zones">{loadError}</Notice>
        ) : rows.length === 0 ? (
          <EmptyState icon={MapPinned} title="No service zones">
            Apply the seed migration to create <code>bogo-city</code>.
          </EmptyState>
        ) : (
          <TableFrame minWidth={640} label="Service zones" className="mt-0">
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
                      <p className="font-semibold">{row.name}</p>
                      <p className="text-xs text-ink-muted">{row.slug}</p>
                    </td>
                    <td className="text-ink-muted">{row.municipalityCode}</td>
                    <td className="text-ink-muted">{row.phase}</td>
                    <td>
                      <Badge tone={row.enabled ? "success" : "neutral"}>
                        {row.enabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </td>
                    <td className="text-ink-muted">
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
      </Card>

      {loadError
        ? null
        : rows.map((row) => {
            const zone = fares.get(row.id);
            if (!zone?.current) return null;
            return (
              <Card key={row.id} className="mt-4">
                <CardTitle className="mb-1">Fare — {row.name}</CardTitle>
                <p className="mb-4 text-xs text-ink-muted">
                  Now: {describeFare(zone.current.config)} Distance:{" "}
                  {distanceBasisLabels[zone.current.config.distanceBasis].toLowerCase()}.
                </p>

                <Notice tone="info" className="mb-4">
                  Until distance quotes go live in the app, new errands are charged this fare&apos;s
                  fee for the shortest distance
                  {` (₱${centavosToPhp(computeDeliveryFeeCentavos(zone.current.config, 0) ?? 0).toLocaleString("en-PH")})`}.
                  Distance pricing applies from then on; errands already priced always keep their fee.
                </Notice>

                <FareEditor zoneId={row.id} zoneName={row.name} initial={zone.current.config} />

                <details className="mt-5">
                  <summary className="cursor-pointer text-xs font-semibold text-ink">
                    History ({zone.history.length})
                  </summary>
                  <ol className="mt-2 space-y-2">
                    {zone.history.map((v, i) => (
                      <li key={v.id} className="rounded-xl bg-surface-muted/60 px-3 py-2 text-xs">
                        <p className="font-semibold text-ink">
                          {when(v.createdAt)}
                          {i === 0 ? <span className="ml-2 font-normal text-success">current</span> : null}
                        </p>
                        <p className="text-ink-muted">{describeFare(v.config)}</p>
                        <p className="text-ink-subtle">
                          {v.createdBy ?? "Set by migration"}
                          {v.note ? ` · ${v.note}` : ""}
                        </p>
                      </li>
                    ))}
                  </ol>
                </details>
              </Card>
            );
          })}
    </>
  );
}
