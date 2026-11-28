import { Card, CardTitle } from "@/components/ui/card";
import { serviceColors } from "@sugo/shared";
import { Star } from "lucide-react";

export function ErrandDetailCard() {
  return (
    <Card>
      <CardTitle className="mb-4">Featured errand</CardTitle>
      <div className="flex items-center gap-3 border-b border-surface-muted pb-4">
        <div className="h-12 w-12 rounded-full bg-gradient-to-br from-brand-teal to-brand-mint" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-brand-navy">Rider · Julien M.</p>
          <p className="text-xs text-slate-500">Tier 2 · Motorcycle</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700">
          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
          4.5
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
        <div>
          <dt className="text-slate-500">Kind</dt>
          <dd className="font-semibold" style={{ color: serviceColors.pabili }}>
            Pabili
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Status</dt>
          <dd className="font-semibold text-brand-teal">In transit</dd>
        </div>
        <div>
          <dt className="text-slate-500">Goods est.</dt>
          <dd className="font-semibold text-brand-navy">₱420</dd>
        </div>
        <div>
          <dt className="text-slate-500">Delivery</dt>
          <dd className="font-semibold text-brand-navy">₱55</dd>
        </div>
      </dl>
      <div className="mt-4 flex items-center justify-between rounded-xl bg-surface-muted px-3 py-2">
        <span className="text-xs text-slate-600">Settlement</span>
        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
          rider_fronts_cod
        </span>
      </div>
    </Card>
  );
}