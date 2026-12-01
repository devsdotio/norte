import { AdminHeader } from "@/components/admin/header";
import { Card, CardTitle } from "@/components/ui/card";

export default function SettingsPage() {
  return (
    <>
      <AdminHeader section="Admin" title="Settings" />
      <Card>
        <CardTitle>Environment</CardTitle>
        <p className="mt-2 text-sm text-slate-600">
          Copy keys from the root <code>.env.example</code> into <code>apps/web-admin/.env</code>
          (the service role key stays server-only).
        </p>
      </Card>
    </>
  );
}