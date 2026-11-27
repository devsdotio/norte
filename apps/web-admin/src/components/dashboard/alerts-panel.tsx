import { Card, CardTitle } from "@/components/ui/card";
import { AlertTriangle } from "lucide-react";

const alerts = [
  {
    title: "KYC pending spike",
    body: "3 riders awaiting document review in the last hour.",
    tone: "warning" as const,
  },
  {
    title: "Float dispute",
    body: "Receipt mismatch flagged on errand — needs admin review.",
    tone: "critical" as const,
  },
];

export function AlertsPanel() {
  return (
    <Card>
      <CardTitle className="mb-4">Alerts</CardTitle>
      <ul className="space-y-3">
        {alerts.map((alert) => (
          <li
            key={alert.title}
            className="rounded-2xl border border-surface-muted bg-slate-50/80 p-3"
          >
            <div className="mb-1 flex items-start gap-2">
              <AlertTriangle
                className={
                  alert.tone === "critical" ? "h-4 w-4 text-service-pabili" : "h-4 w-4 text-service-padeliver"
                }
              />
              <p className="text-sm font-semibold text-brand-navy">{alert.title}</p>
            </div>
            <p className="text-xs text-slate-600">{alert.body}</p>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="mt-4 w-full rounded-xl bg-brand-cobalt py-2.5 text-sm font-semibold text-white"
      >
        View details
      </button>
    </Card>
  );
}