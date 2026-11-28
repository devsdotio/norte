import { Card, CardTitle } from "@/components/ui/card";

export function DeliveryPerformance() {
  return (
    <Card className="bg-gradient-to-br from-brand-cobalt to-[#2563EB] text-white">
      <CardTitle className="mb-1 text-white/90">On-time delivery</CardTitle>
      <p className="font-display text-4xl font-bold">94%</p>
      <p className="mt-1 text-xs text-white/80">Pilot goal: 90%</p>
      <PerformanceBars />
      <button
        type="button"
        className="mt-4 w-full rounded-xl border border-white/30 bg-white/10 py-2 text-sm font-semibold backdrop-blur"
      >
        View report
      </button>
    </Card>
  );
}

function PerformanceBars() {
  const heights = [40, 55, 48, 62, 58, 70, 65];
  return (
    <div className="mt-6 flex h-16 items-end justify-between gap-1">
      {heights.map((h, i) => (
        <div
          key={i}
          className="w-full rounded-t bg-white/40"
          style={{ height: `${h}%` }}
        />
      ))}
    </div>
  );
}