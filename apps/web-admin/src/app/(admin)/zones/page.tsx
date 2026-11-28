import { AdminHeader } from "@/components/admin/header";
import { Card, CardTitle } from "@/components/ui/card";
import { PHASE1_BOGO } from "@sugo/shared";

export default function ZonesPage() {
  return (
    <>
      <AdminHeader section="Config" title="Zones & fares" />
      <Card>
        <CardTitle>Pilot zone</CardTitle>
        <dl className="mt-4 grid gap-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-500">Slug</dt>
            <dd className="font-semibold">{PHASE1_BOGO.zoneSlug}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Delivery base</dt>
            <dd className="font-semibold">₱{PHASE1_BOGO.deliveryFeeBasePhp}</dd>
          </div>
        </dl>
        <p className="mt-4 text-xs text-slate-500">
          Overrides live in <code>service_zones</code>; defaults in PHASE1_BOGO.
        </p>
      </Card>
    </>
  );
}