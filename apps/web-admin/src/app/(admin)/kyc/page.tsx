import { AdminHeader } from "@/components/admin/header";
import { Card, CardTitle } from "@/components/ui/card";

export default function KycPage() {
  return (
    <>
      <AdminHeader section="Trust" title="KYC queue" />
      <Card>
        <CardTitle className="mb-2">Riders awaiting review</CardTitle>
        <p className="text-sm text-slate-600">
          Connect <code className="rounded bg-surface-muted px-1">rider_profiles</code> via service
          role — approve / reject (F1.4, F7.4).
        </p>
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
          No rows loaded · Supabase wiring next
        </div>
      </Card>
    </>
  );
}