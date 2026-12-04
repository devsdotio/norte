import { AdminHeader } from "@/components/admin/header";
import { Card, CardTitle } from "@/components/ui/card";

export default function SettingsPage() {
  return (
    <>
      <AdminHeader section="Admin" title="Settings" />
      <Card>
        <CardTitle>Coming soon</CardTitle>
        <p className="mt-2 text-sm text-ink-muted">
          Account and pilot settings will live here. For now, ask the Norte developers if something needs
          changing.
        </p>
      </Card>
    </>
  );
}