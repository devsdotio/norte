import {
  ArrowDownToLine,
  ArrowUpToLine,
  BadgePercent,
  Clock,
  CreditCard,
  HandCoins,
  Headset,
  KeyRound,
  type LucideIcon,
  MapPinOff,
  MessageCircle,
  PackageCheck,
  Phone,
  Power,
  ReceiptText,
  ShieldAlert,
  ShoppingBasket,
  UserRound,
  Wallet,
} from "lucide-react";

import { AdminHeader } from "@/components/admin/header";
import { CustomerTrustControl } from "@/components/settings/customer-trust-form";
import { PaymentSettingsControl } from "@/components/settings/payment-settings-form";
import { HandoffCodeMinControl } from "@/components/settings/handoff-code-min-form";
import { RIDE_DISCOUNT_LAW_NOTE, RideDiscountControl } from "@/components/rides/ride-discount-form";
import { SupportContactControl } from "@/components/settings/support-contact-form";
import { peso } from "@/components/credit/money";
import { Badge } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { Details } from "@/components/ui/details";
import { Notice } from "@/components/ui/notice";
import {
  fetchCustomerTrustSettings,
  fetchPaymentSettings,
  fetchSupportContact,
  type AdminCustomerTrustSettings,
  type PaymentSettings,
} from "@/lib/admin/credit";
import { fetchHandoffCodeMin } from "@/lib/admin/handoff-reviews";
import { permilleToPercentText } from "@/lib/admin/ride-limits";
import { fetchRideDiscount } from "@/lib/admin/rides";
import { friendlyAdminError } from "@/lib/friendly-error";

/** One settings group as it is now; Edit opens its form. */
function SettingsSection({
  icon,
  title,
  description,
  edit,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  edit: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-4">
        <div>
          <CardTitle icon={icon}>{title}</CardTitle>
          <p className="mt-1 text-xs text-ink-muted">{description}</p>
        </div>
        {edit}
      </div>
      <div className="mt-5">{children}</div>
    </Card>
  );
}

function OnOff({ on }: { on: boolean }) {
  return <Badge tone={on ? "success" : "neutral"} icon={on ? undefined : Power}>{on ? "On" : "Off"}</Badge>;
}

function NotSet() {
  return <Badge tone="warning">Not set</Badge>;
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
  const [payment, customer, contact, handoffCode, discount] = await Promise.allSettled([
    fetchPaymentSettings(),
    fetchCustomerTrustSettings(),
    fetchSupportContact(),
    fetchHandoffCodeMin(),
    fetchRideDiscount(),
  ]);
  const codeMin = handoffCode.status === "fulfilled" ? handoffCode.value : null;
  const rideDiscount = discount.status === "fulfilled" ? discount.value : null;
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
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <SettingsSection
          icon={Wallet}
          edit={settings ? <PaymentSettingsControl initial={settings} /> : null}
          title="Rider top-ups"
          description="Riders prepay commission credit with GCash, online through PayMongo or by sending GCash to Norte. Every change here is saved with your name."
        >
          {loadError || !settings ? (
            <Notice tone="danger" title="Couldn't load settings">
              {loadError ?? "Refresh the page to try again."}
            </Notice>
          ) : (
            <Details
              items={[
                ["GCash account name", settings.gcashAccountName || <NotSet key="n" />, UserRound],
                ["GCash number", settings.gcashNumber || <NotSet key="n" />, Phone],
                ["Needed to go online", peso(settings.minOnlineCreditCentavos), Power],
                ["Smallest top-up", peso(settings.topupMinCentavos), ArrowDownToLine],
                ["Largest top-up", peso(settings.topupMaxCentavos), ArrowUpToLine],
                ["Pay online (PayMongo)", <OnOff key="x" on={settings.onlineTopupsEnabled} />, CreditCard],
                ["Manual GCash", <OnOff key="m" on={settings.manualTopupsEnabled} />, HandCoins],
                ["Online checkout expiry", `${settings.onlinePaymentExpiryMinutes} minutes`, Clock],
              ]}
            />
          )}
        </SettingsSection>
        <div className="grid gap-4">
          <SettingsSection
            icon={ShieldAlert}
            edit={trust ? <CustomerTrustControl initial={trust} /> : null}
            title="New customers"
            description="Limits riders' cash risk on customers they don't know yet. Changes apply to the next errand a customer orders."
          >
            {trustError || !trust ? (
              <Notice tone="danger" title="Couldn't load new-customer settings">
                {trustError ?? "Refresh the page to try again."}
              </Notice>
            ) : (
              <Details
                items={[
                  ["Cash-on-delivery item limit", peso(trust.goodsCapCentavos), ShoppingBasket],
                  ["Until this many delivered errands", trust.untilDelivered, PackageCheck],
                  ["Wrong-pin reports before review", trust.wrongPinFlagReports, MapPinOff],
                ]}
              />
            )}
          </SettingsSection>
          <SettingsSection
            icon={Headset}
            edit={support ? <SupportContactControl initial={support} /> : null}
            title="Support contact"
            description="How riders and customers reach Norte when the app tells them to contact support."
          >
            {supportError || !support ? (
              <Notice tone="danger" title="Couldn't load the support contact">
                {supportError ?? "Refresh the page to try again."}
              </Notice>
            ) : (
              <Details
                items={[
                  ["Support phone", support.phone || <NotSet key="n" />, Phone],
                  ["Facebook page or Messenger link", support.facebookUrl || <NotSet key="n" />, MessageCircle],
                ]}
              />
            )}
          </SettingsSection>
          <SettingsSection
            icon={KeyRound}
            edit={codeMin ? <HandoffCodeMinControl initialCentavos={codeMin.centavos} /> : null}
            title="Handoff code"
            description="For high-value orders: the customer gets a 4-digit code and the rider types it at the door to complete."
          >
            {codeMin == null ? (
              <Notice tone="danger" title="Couldn't load the handoff code setting">
                Refresh the page to try again. If it keeps failing, the database may not have the handoff migration yet.
              </Notice>
            ) : (
              <Details
                items={[
                  ["Asked when the receipt is at least", codeMin.centavos == null ? "Never" : peso(codeMin.centavos), ReceiptText],
                ]}
              />
            )}
          </SettingsSection>
          <SettingsSection
            icon={BadgePercent}
            edit={rideDiscount != null ? <RideDiscountControl initialPermille={rideDiscount} /> : null}
            title="Passenger discount"
            description={`${RIDE_DISCOUNT_LAW_NOTE} Applies to passenger rides in every zone once booking opens.`}
          >
            {rideDiscount == null ? (
              <Notice tone="danger" title="Couldn't load the passenger discount">
                Refresh the page to try again. If it keeps failing, the database may not have the passenger rides migration yet.
              </Notice>
            ) : (
              <Details items={[["Discount on one passenger's fare", permilleToPercentText(rideDiscount), BadgePercent]]} />
            )}
          </SettingsSection>
        </div>
      </div>
    </>
  );
}
