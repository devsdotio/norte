import { PHASE1_BOGO, centavosToPhp } from "@norte/shared";

import { AdminHeader } from "@/components/admin/header";
import { Card, CardTitle } from "@/components/ui/card";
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
        <p className="mb-4 text-xs text-slate-500">
          Fee overrides come from <code>service_zones</code>; defaults in PHASE1_BOGO (₱
          {PHASE1_BOGO.deliveryFeeBasePhp} base, {PHASE1_BOGO.commissionRateOnDelivery * 100}%
          commission on delivery).
        </p>

        {loadError ? (
          <div className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{loadError}</div>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
            No service zones. Apply the seed migration to create <code>bogo-city</code>.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-surface-muted">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-surface-muted/80 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Zone</th>
                  <th className="px-4 py-3">Municipality</th>
                  <th className="px-4 py-3">Phase</th>
                  <th className="px-4 py-3">Enabled</th>
                  <th className="px-4 py-3">Delivery base</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-muted bg-white">
                {rows.map((row) => (
                  <tr key={row.id} className="text-brand-graphite">
                    <td className="px-4 py-3">
                      <p className="font-semibold">{row.name}</p>
                      <p className="text-xs text-slate-500">{row.slug}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{row.municipalityCode}</td>
                    <td className="px-4 py-3 text-slate-600">{row.phase}</td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          row.enabled ? "font-semibold text-emerald-700" : "text-slate-500"
                        }
                      >
                        {row.enabled ? "Enabled" : "Disabled"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      ₱
                      {centavosToPhp(row.deliveryFeeCentavos).toLocaleString("en-PH", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
