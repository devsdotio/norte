import { AdminHeader } from "@/components/admin/header";
import { Card, CardTitle } from "@/components/ui/card";

export default function SettingsPage() {
  return (
    <>
      <AdminHeader section="Admin" title="Settings" />
      <Card>
        <CardTitle>Environment</CardTitle>
        <p className="mt-2 text-sm text-slate-600">
          Copy <code>.env.local.example</code> → <code>.env.local</code> with Supabase keys (service
          role server-only).
        </p>
      </Card>
    </>
  );
}