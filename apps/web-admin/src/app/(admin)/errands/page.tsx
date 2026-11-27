import { AdminHeader } from "@/components/admin/header";
import { Card, CardTitle } from "@/components/ui/card";

export default function ErrandsPage() {
  return (
    <>
      <AdminHeader section="Operations" title="Errands" />
      <Card>
        <CardTitle>Active & recent errands</CardTitle>
        <p className="mt-2 text-sm text-slate-600">List from `public.errands` with status filters.</p>
      </Card>
    </>
  );
}