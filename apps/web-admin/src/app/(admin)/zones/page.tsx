import { PHASE1_BOGO, centavosToPhp } from "@norte/shared";

import { AdminHeader } from "@/components/admin/header";
import { MapPinned } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState, Notice } from "@/components/ui/notice";
import { TableFrame, tableBody, tableHead } from "@/components/ui/table";
import { fetchZones, type ZoneListRow } from "@/lib/admin/zones";

export default async function ZonesPage() {
  let rows: ZoneListRow[] = [];
  let loadError: string | null = null;

  try {
    rows = await fetchZones();
  } catch (e) {
    loadError =
      e instanceof Error
        ? e.message
        : "Could not load zones. Check SUPABASE_SERVICE_ROLE_KEY in .env.local.";
  }

  return (
    <>
      <AdminHeader section="Config" title="Zones & fares" />

      <Card>
        <CardTitle className="mb-1">Service zones</CardTitle>
        <p className="mb-4 text-xs text-ink-muted">
          Fee overrides come from <code>service_zones</code>; defaults in PHASE1_BOGO (₱
          {PHASE1_BOGO.deliveryFeeBasePhp} base, {PHASE1_BOGO.commissionRateOnDelivery * 100}%
          commission on delivery).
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
                  <th>Delivery base</th>
                </tr>
              </thead>
              <tbody className={tableBody}>
                {rows.map((row) => (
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
                      ₱
                      {centavosToPhp(row.deliveryFeeCentavos).toLocaleString("en-PH", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
          </TableFrame>
        )}
      </Card>
    </>
  );
}
