import { brandColors, feedbackColors } from "@norte/shared";
import { Card, CardTitle } from "@/components/ui/card";

const BUCKETS = [
  {
    label: "Delivered",
    color: feedbackColors.success,
    statuses: ["delivered"],
  },
  {
    label: "In progress",
    color: brandColors.electricBlue,
    statuses: ["confirmed", "purchasing", "picking_up", "in_transit"],
  },
  {
    label: "Awaiting",
    color: feedbackColors.warning,
    statuses: ["awaiting_rider", "awaiting_confirm"],
  },
  {
    label: "Cancelled",
    color: "#94A3B8",
    statuses: ["cancelled"],
  },
  {
    label: "Disputed",
    color: feedbackColors.danger,
    statuses: ["disputed"],
  },
] as const;

export function StatusDistribution({
  byStatus,
  total,
}: {
  byStatus: Record<string, number>;
  total: number;
}) {
  const slices = BUCKETS.map((bucket) => {
    const count = bucket.statuses.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0);
    const pct = total > 0 ? Math.round((count / total) * 100) : 0;
    return { label: bucket.label, color: bucket.color, count, pct };
  }).filter((slice) => slice.count > 0);

  let offset = 0;
  const arcs = slices.map((slice) => {
    const arc = { ...slice, offset };
    offset += slice.pct;
    return arc;
  });

  return (
    <Card>
      <CardTitle className="mb-4">Errand status mix</CardTitle>
      <div className="relative mx-auto h-32 w-32">
        <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
          <circle cx="18" cy="18" r="15.9" fill="none" className="stroke-surface-muted" strokeWidth="3" />
          {arcs.map((arc) => (
            <circle
              key={arc.label}
              cx="18"
              cy="18"
              r="15.9"
              fill="none"
              pathLength={100}
              stroke={arc.color}
              strokeWidth="3"
              strokeDasharray={`${arc.pct} ${100 - arc.pct}`}
              strokeDashoffset={-arc.offset}
            />
          ))}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-lg font-bold text-brand-graphite">
          {total}
        </span>
        <span className="absolute inset-x-0 bottom-2 text-center text-[9px] text-slate-500">
          last 7 days
        </span>
      </div>
      {slices.length === 0 ? (
        <p className="mt-4 text-center text-xs text-slate-500">No errands yet.</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {slices.map((slice) => (
            <li key={slice.label} className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-slate-600">
                <span className="h-2 w-2 rounded-full" style={{ background: slice.color }} />
                {slice.label}
              </span>
              <span className="font-semibold text-brand-graphite">
                {slice.count} · {slice.pct}%
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
