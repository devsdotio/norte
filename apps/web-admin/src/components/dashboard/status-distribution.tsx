import { Card, CardTitle } from "@/components/ui/card";

const slices = [
  { label: "Delivered", pct: 60, color: "#14B8A6" },
  { label: "In progress", pct: 25, color: "#1D4ED8" },
  { label: "Awaiting", pct: 10, color: "#F59E0B" },
  { label: "Cancelled", pct: 5, color: "#94A3B8" },
];

export function StatusDistribution() {
  return (
    <Card>
      <CardTitle className="mb-4">Errand status mix</CardTitle>
      <ServerDonut />
      <ul className="mt-4 space-y-2">
        {slices.map((s) => (
          <li key={s.label} className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-slate-600">
              <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
            <span className="font-semibold text-brand-navy">{s.pct}%</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ServerDonut() {
  return (
    <div className="relative mx-auto h-32 w-32">
      <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
        <circle cx="18" cy="18" r="15.9" fill="none" stroke="#E8ECF4" strokeWidth="3" />
        <circle
          cx="18"
          cy="18"
          r="15.9"
          fill="none"
          stroke="#14B8A6"
          strokeWidth="3"
          strokeDasharray="60 40"
        />
        <circle
          cx="18"
          cy="18"
          r="15.9"
          fill="none"
          stroke="#1D4ED8"
          strokeWidth="3"
          strokeDasharray="25 75"
          strokeDashoffset="-60"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-lg font-bold text-brand-navy">
        142
      </span>
      <span className="absolute inset-x-0 bottom-2 text-center text-[9px] text-slate-500">7d total</span>
    </div>
  );
}