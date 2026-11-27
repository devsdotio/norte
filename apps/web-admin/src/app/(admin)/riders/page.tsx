import { AdminHeader } from "@/components/admin/header";
import { Card, CardTitle } from "@/components/ui/card";

export default function RidersPage() {
  return (
    <>
      <AdminHeader section="Fleet" title="Riders" />
      <Card>
        <CardTitle>Online riders & float</CardTitle>
        <p className="mt-2 text-sm text-slate-600">
          `rider_profiles` + `rider_presence` — tier caps from @sugo/shared.
        </p>
      </Card>
    </>
  );
}