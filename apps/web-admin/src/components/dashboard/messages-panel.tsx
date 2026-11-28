import { Card, CardTitle } from "@/components/ui/card";

const messages = [
  { from: "Ops · Bogo", preview: "KYC batch approved for 2 riders.", time: "2m", unread: true },
  { from: "Sophie · Customer", preview: "Errand delay near market area.", time: "18m", unread: false },
  { from: "Thomas · Rider", preview: "Receipt upload for errand #1042.", time: "1h", unread: false },
];

export function MessagesPanel() {
  return (
    <Card>
      <CardTitle className="mb-4">Messages</CardTitle>
      <ul className="space-y-3">
        {messages.map((m) => (
          <li key={m.from} className="flex gap-3 border-b border-surface-muted pb-3 last:border-0 last:pb-0">
            <div
              className={`mt-1 h-2 w-2 shrink-0 rounded-full ${m.unread ? "bg-brand-cobalt" : "bg-slate-300"}`}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-brand-navy">{m.from}</p>
              <p className="truncate text-xs text-slate-600">{m.preview}</p>
            </div>
            <span className="text-[10px] text-slate-400">{m.time}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}