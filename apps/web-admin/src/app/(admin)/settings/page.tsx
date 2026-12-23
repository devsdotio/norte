import { AdminHeader } from "@/components/admin/header";
import { CustomerTrustForm } from "@/components/settings/customer-trust-form";
import { PaymentSettingsForm } from "@/components/settings/payment-settings-form";
import { HandoffCodeMinForm } from "@/components/settings/handoff-code-min-form";
import { SupportContactForm } from "@/components/settings/support-contact-form";
import { Card, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import {
  fetchCustomerTrustSettings,
  fetchPaymentSettings,
  fetchSupportContact,
  type AdminCustomerTrustSettings,
  type PaymentSettings,
} from "@/lib/admin/credit";
import { fetchHandoffCodeMin } from "@/lib/admin/handoff-reviews";
import { friendlyAdminError } from "@/lib/friendly-error";

export default async function SettingsPage() {
  let settings: PaymentSettings | null = null;
  let loadError: string | null = null;
  let trust: AdminCustomerTrustSettings | null = null;
  let trustError: string | null = null;
  let support: Awaited<ReturnType<typeof fetchSupportContact>> | null = null;
  let supportError: string | null = null;

  // Separate reads: one card failing doesn't hide the other.
  const [payment, customer, contact, handoffCode] = await Promise.allSettled([
    fetchPaymentSettings(),
    fetchCustomerTrustSettings(),
    fetchSupportContact(),
    fetchHandoffCodeMin(),
  ]);
  const codeMin = handoffCode.status === "fulfilled" ? handoffCode.value : null;
  if (payment.status === "fulfilled") {
    settings = payment.value;
  } else {
    loadError = friendlyAdminError(payment.reason, "We couldn't load the settings. Refresh the page to try again.");
  }
  if (customer.status === "fulfilled") {
    trust = customer.value;
  } else {
    trustError = friendlyAdminError(
      customer.reason,
      "We couldn't load the new-customer settings. Refresh the page to try again.",
    );
  }
  if (contact.status === "fulfilled") {
    support = contact.value;
  } else {
    supportError = friendlyAdminError(contact.reason, "We couldn't load the support contact. Refresh the page to try again.");
  }

  return (
    <>
      <AdminHeader section="Admin" title="Settings" />
      <Card>
        <CardTitle className="mb-1">Rider top-ups</CardTitle>
        <p className="mb-4 text-xs text-ink-muted">
          Riders prepay commission credit with GCash, through Xendit or by sending it to Norte. Every change here
          is saved with your name.
        </p>
        {loadError || !settings ? (
          <Notice tone="danger" title="Couldn't load settings">
            {loadError ?? "Refresh the page to try again."}
          </Notice>
        ) : (
          <PaymentSettingsForm initial={settings} />
        )}
      </Card>
      <Card className="mt-4">
        <CardTitle className="mb-1">New customers</CardTitle>
        <p className="mb-4 text-xs text-ink-muted">
          Limits riders&apos; cash risk on customers they don&apos;t know yet. Changes apply to the next errand a
          customer orders.
        </p>
        {trustError || !trust ? (
          <Notice tone="danger" title="Couldn't load new-customer settings">
            {trustError ?? "Refresh the page to try again."}
          </Notice>
        ) : (
          <CustomerTrustForm initial={trust} />
        )}
      </Card>
      <Card className="mt-4">
        <CardTitle className="mb-1">Support contact</CardTitle>
        <p className="mb-4 text-xs text-ink-muted">
          How riders and customers reach Norte when the app tells them to contact support.
        </p>
        {supportError || !support ? (
          <Notice tone="danger" title="Couldn't load the support contact">
            {supportError ?? "Refresh the page to try again."}
          </Notice>
        ) : (
          <SupportContactForm initial={support} />
        )}
      </Card>
      <Card className="mt-4">
        <CardTitle className="mb-1">Handoff code</CardTitle>
        <p className="mb-4 text-xs text-ink-muted">
          For high-value orders: the customer gets a 4-digit code and the rider types it at the door to complete.
        </p>
        {codeMin == null ? (
          <Notice tone="danger" title="Couldn't load the handoff code setting">
            Refresh the page to try again. If it keeps failing, the database may not have the handoff migration yet.
          </Notice>
        ) : (
          <HandoffCodeMinForm initialCentavos={codeMin.centavos} />
        )}
      </Card>
    </>
  );
}
