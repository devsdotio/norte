import { centavosToPhp } from "@norte/shared";

import type { RiderListRow } from "@/lib/admin/riders";

const kycBadgeClass: Record<string, string> = {
  approved: "bg-emerald-100 text-emerald-800",
  pending: "bg-amber-100 text-amber-800",
  resubmit: "bg-amber-100 text-amber-800",
  rejected: "bg-red-100 text-red-800",
  suspended: "bg-red-100 text-red-800",
};

const tierLabel: Record<number, string> = {
  1: "Micro",
  2: "Moto",
  3: "Local utility",
  4: "Four wheel",
};

function peso(centavos: number): string {
  return `₱${centavosToPhp(centavos).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function services(row: RiderListRow): string {
  const enabled = [
    row.pabiliEnabled ? "Pabili" : null,
    row.padeliverEnabled ? "Padeliver" : null,
  ].filter(Boolean);
  return enabled.length > 0 ? enabled.join(" + ") : "None";
}

export function RidersTable({ rows }: { rows: RiderListRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
        No rider profiles yet. Riders appear here after onboarding.
      </div>
    );
  }

  return (
    <div className="mt-4 overflow-x-auto rounded-2xl border border-surface-muted">
      <table className="w-full min-w-[960px] text-left text-sm">
        <thead className="bg-surface-muted/80 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">Rider</th>
            <th className="px-4 py-3">Tier</th>
            <th className="px-4 py-3">KYC</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Services</th>
            <th className="px-4 py-3">Declared</th>
            <th className="px-4 py-3">Reserved</th>
            <th className="px-4 py-3">Available</th>
            <th className="px-4 py-3">Last ping</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-muted bg-white">
          {rows.map((row) => (
            <tr key={row.id} className="text-brand-graphite">
              <td className="px-4 py-3">
                <p className="font-semibold">{row.name}</p>
                <p className="text-xs text-slate-500">{row.phone ?? "—"}</p>
              </td>
              <td className="px-4 py-3 text-slate-600">
                {tierLabel[row.vehicleTier] ?? `Tier ${row.vehicleTier}`}
              </td>
              <td className="px-4 py-3">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${
                    kycBadgeClass[row.kycStatus] ?? "bg-slate-100 text-slate-700"
                  }`}
                >
                  {row.kycStatus}
                </span>
              </td>
              <td className="px-4 py-3">
                <span
                  className={
                    row.online
                      ? "font-semibold text-emerald-700"
                      : "text-slate-500"
                  }
                >
                  {row.online ? "Online" : "Offline"}
                </span>
              </td>
              <td className="px-4 py-3 text-slate-600">{services(row)}</td>
              <td className="px-4 py-3 text-slate-600">{peso(row.declaredCentavos)}</td>
              <td className="px-4 py-3 text-slate-600">{peso(row.reservedCentavos)}</td>
              <td className="px-4 py-3 font-semibold">{peso(row.availableCentavos)}</td>
              <td className="px-4 py-3 text-xs text-slate-500">
                {row.lastLocationAt
                  ? new Date(row.lastLocationAt).toLocaleString("en-PH", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })
                  : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
