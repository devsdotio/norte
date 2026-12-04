import { AdminHeader } from "@/components/admin/header";
import { PaymentSettingsForm } from "@/components/settings/payment-settings-form";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { fetchPaymentSettings, type PaymentSettings } from "@/lib/admin/credit";
import { friendlyAdminError } from "@/lib/friendly-error";

export default async function SettingsPage() {
  let settings: PaymentSettings | null = null;
  let loadError: string | null = null;

  try {
    settings = await fetchPaymentSettings();
  } catch (e) {
    loadError = friendlyAdminError(e, "We couldn't load the settings. Refresh the page to try again.");
  }

  return (
    <>
      <AdminHeader section="Admin" title="Settings" />
      <Card>
        <CardTitle className="mb-1">Rider top-ups</CardTitle>
        <p className="mb-4 text-xs text-ink-muted">
          Riders prepay commission credit by sending GCash to Norte. Every change here is saved with your name.
        </p>
        {loadError || !settings ? (
          <Notice tone="danger" title="Couldn't load settings">
            {loadError ?? "Refresh the page to try again."}
          </Notice>
        ) : (
          <PaymentSettingsForm initial={settings} />
        )}
      </Card>
    </>
  );
}
