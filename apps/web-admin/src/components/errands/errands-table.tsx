import type { ErrandListRow } from "@/lib/admin/errands";
import { centavosToPhp } from "@norte/shared";

const statusBadgeClass: Record<string, string> = {
  awaiting_rider: "bg-slate-100 text-slate-700",
  awaiting_confirm: "bg-amber-100 text-amber-800",
  confirmed: "bg-sky-100 text-sky-800",
  purchasing: "bg-indigo-100 text-indigo-800",
  picking_up: "bg-indigo-100 text-indigo-800",
  in_transit: "bg-violet-100 text-violet-800",
  delivered: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-slate-200 text-slate-600",
  disputed: "bg-red-100 text-red-800",
};

const statusLabel: Record<string, string> = {
  awaiting_rider: "Awaiting rider",
  awaiting_confirm: "Awaiting confirm",
  confirmed: "Confirmed",
  purchasing: "Purchasing",
  picking_up: "Picking up",
  in_transit: "In transit",
  delivered: "Delivered",
  cancelled: "Cancelled",
  disputed: "Disputed",
};

function peso(centavos: number): string {
  return `₱${centavosToPhp(centavos).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function ErrandsTable({ rows }: { rows: ErrandListRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
        No errands yet. Customer requests from the mobile app appear here.
      </div>
    );
  }

  return (
    <div className="mt-4 overflow-x-auto rounded-2xl border border-surface-muted">
      <table className="w-full min-w-[860px] text-left text-sm">
        <thead className="bg-surface-muted/80 text-xs font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">Created</th>
            <th className="px-4 py-3">Kind</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Customer</th>
            <th className="px-4 py-3">Rider</th>
            <th className="px-4 py-3">Budget</th>
            <th className="px-4 py-3">Delivery</th>
            <th className="px-4 py-3">Drop-off</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-muted bg-white">
          {rows.map((row) => (
            <tr key={row.id} className="text-brand-graphite">
              <td className="px-4 py-3 text-slate-600">
                {new Date(row.createdAt).toLocaleString("en-PH", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </td>
              <td className="px-4 py-3 capitalize text-slate-600">{row.kind}</td>
              <td className="px-4 py-3">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    statusBadgeClass[row.status] ?? "bg-slate-100 text-slate-700"
                  }`}
                >
                  {statusLabel[row.status] ?? row.status}
                </span>
              </td>
              <td className="px-4 py-3 font-semibold">{row.customerName}</td>
              <td className="px-4 py-3 text-slate-600">
                {row.riderName ?? (
                  <span className="text-xs text-slate-400">Not assigned</span>
                )}
              </td>
              <td className="px-4 py-3 text-slate-600">
                {peso(row.estimatedGoodsCentavos)}
              </td>
              <td className="px-4 py-3 text-slate-600">{peso(row.deliveryFeeCentavos)}</td>
              <td className="px-4 py-3 text-slate-600">{row.dropoffLandmark}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
