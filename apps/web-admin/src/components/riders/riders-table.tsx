import { centavosToPhp, isAdverseKycEvent, kycEventTitle } from "@norte/shared";

import type { RiderEventRow, RiderListRow } from "@/lib/admin/riders";

import { RiderStatusControl } from "./rider-status-control";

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

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
}

/** Collapsible remark history (rider_kyc_events), newest first. */
function History({ events }: { events: RiderEventRow[] }) {
  if (events.length === 0) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer select-none text-slate-500 hover:text-brand-graphite">
        History ({events.length})
      </summary>
      <ol className="mt-1.5 space-y-1.5 border-l border-surface-muted pl-3">
        {events.map((item) => (
          <li key={item.id}>
            <p
              className={
                isAdverseKycEvent(item.event)
                  ? "font-semibold text-red-700"
                  : "font-semibold text-brand-graphite"
              }
            >
              {kycEventTitle(item.event, item.documentKind)}
            </p>
            <p className="text-slate-500">{when(item.createdAt)}</p>
            {item.note ? <p className="text-slate-600">“{item.note}”</p> : null}
          </li>
        ))}
      </ol>
    </details>
  );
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
      <table className="w-full min-w-[1080px] text-left text-sm">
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
            <th className="px-4 py-3 text-right">Account</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-muted bg-white">
          {rows.map((row) => (
            <tr key={row.id} className="text-brand-graphite">
              <td className="px-4 py-3">
                <p className="font-semibold">{row.name}</p>
                <p className="text-xs text-slate-500">{row.phone ?? "—"}</p>
                <History events={row.events} />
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
                {row.statusNote && (row.kycStatus === "suspended" || row.kycStatus === "rejected") ? (
                  <p className="mt-1 max-w-[12rem] text-xs text-slate-500">“{row.statusNote}”</p>
                ) : null}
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
              <td className="px-4 py-3 align-top">
                <RiderStatusControl riderId={row.id} kycStatus={row.kycStatus} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
