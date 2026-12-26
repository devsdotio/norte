import { Headset, KeyRound, ShieldAlert, Wallet, type LucideIcon } from "lucide-react";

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

/** One settings group: what it does on the left, its form on the right (stacked on narrow screens). */
function SettingsSection({
  icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="grid gap-4 xl:grid-cols-[18rem_minmax(0,1fr)] xl:gap-8">
      <div>
        <CardTitle icon={icon}>{title}</CardTitle>
        <p className="mt-1 text-xs text-ink-muted">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </Card>
  );
}

export const metadata = { title: "Settings" };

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
      <div className="grid gap-4">
        <SettingsSection
          icon={Wallet}
          title="Rider top-ups"
          description="Riders prepay commission credit with GCash, through Xendit or by sending it to Norte. Every change here is saved with your name."
        >
          {loadError || !settings ? (
            <Notice tone="danger" title="Couldn't load settings">
              {loadError ?? "Refresh the page to try again."}
            </Notice>
          ) : (
            <PaymentSettingsForm initial={settings} />
          )}
        </SettingsSection>
        <SettingsSection
          icon={ShieldAlert}
          title="New customers"
          description="Limits riders' cash risk on customers they don't know yet. Changes apply to the next errand a customer orders."
        >
          {trustError || !trust ? (
            <Notice tone="danger" title="Couldn't load new-customer settings">
              {trustError ?? "Refresh the page to try again."}
            </Notice>
          ) : (
            <CustomerTrustForm initial={trust} />
          )}
        </SettingsSection>
        <SettingsSection
          icon={Headset}
          title="Support contact"
          description="How riders and customers reach Norte when the app tells them to contact support."
        >
          {supportError || !support ? (
            <Notice tone="danger" title="Couldn't load the support contact">
              {supportError ?? "Refresh the page to try again."}
            </Notice>
          ) : (
            <SupportContactForm initial={support} />
          )}
        </SettingsSection>
        <SettingsSection
          icon={KeyRound}
          title="Handoff code"
          description="For high-value orders: the customer gets a 4-digit code and the rider types it at the door to complete."
        >
          {codeMin == null ? (
            <Notice tone="danger" title="Couldn't load the handoff code setting">
              Refresh the page to try again. If it keeps failing, the database may not have the handoff migration yet.
            </Notice>
          ) : (
            <HandoffCodeMinForm initialCentavos={codeMin.centavos} />
          )}
        </SettingsSection>
      </div>
    </>
  );
}
