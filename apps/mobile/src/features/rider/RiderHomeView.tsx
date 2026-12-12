import type { KycStatus } from "@norte/shared";
import type { ReactNode } from "react";
import { Switch, Text, View } from "react-native";

import {
  AppHeader,
  AppScreen,
  BottomBar,
  Card,
  KitButton,
  ListRow,
  Notice,
  Section,
  StatTile,
  TextField,
  color,
  space,
  type,
} from "@/components/kit";
import { AccountCard } from "@/features/shared/AccountCard";

import { formatLocationTime, kycLabelFor } from "./catalog";
import { OnlineToggle } from "./OnlineToggle";

import { peso, pesoFromCentavos } from "@/features/shared/money";
import type { CreditSummary } from "@/lib/rider-credit";

import { creditSummaryDetail, needsCreditToGoOnline } from "./credit-catalog";

const switchColors = {
  trackColor: { false: color.border, true: color.coral },
  thumbColor: color.white,
  ios_backgroundColor: color.border,
  // react-native-web reads the "on" knob colour from this web-only prop.
  ...({ activeThumbColor: color.white } as object),
};

export type RiderHomeViewProps = {
  /** null while the rider profile is loading or missing. */
  rider: {
    tier: number;
    kycStatus: KycStatus;
    kycApproved: boolean;
    pabiliEnabled: boolean;
    padeliverEnabled: boolean;
  } | null;
  online: boolean;
  canGoOnline: boolean;
  /** Which action is running: "online" | "cash" | "services" | "loc". */
  busy: string | null;
  availablePhp: number | null;
  /** Commission credit (ADR-028); null while loading or if it couldn't be read. */
  credit: CreditSummary | null;
  onOpenCredit: () => void;
  capPhp: number | null;
  cashInput: string;
  onCashInput: (v: string) => void;
  lastLocationAt: string | null;
  locationNote: string | null;
  /** Confirmation after cash on hand is saved. */
  cashNote: string | null;
  error: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onToggleOnline: (next: boolean) => void;
  onSaveCash: () => void;
  onToggleService: (kind: "pabili" | "padeliver", next: boolean) => void;
  onRefreshLocation: () => void;
  onOpenJobs: () => void;
  onOpenReview: () => void;
  account: {
    phone: string | null | undefined;
    fallback?: string | null;
    onSignOut: () => void;
    /** "Switch to ordering" (F1.13); the prototype has none. */
    switchRow?: ReactNode;
  };
};

/** Rider home, layout only. The screen in app/(rider)/home owns the data. */
export function RiderHomeView(p: RiderHomeViewProps) {
  const r = p.rider;
  // Check the amount as it's typed, not after saving (error prevention).
  const cashText = p.cashInput.replace(/,/g, "").trim();
  const cashAmount = Number.parseFloat(cashText);
  const cashInvalid = cashText !== "" && (!Number.isFinite(cashAmount) || cashAmount < 0);
  const overCap = p.capPhp != null && Number.isFinite(cashAmount) && cashAmount > p.capPhp;
  const cashError = cashInvalid
    ? "Enter an amount in pesos."
    : overCap && p.capPhp != null
      ? `Your tier caps cash on hand at ${peso(p.capPhp)}.`
      : undefined;

  return (
    <AppScreen
      refreshing={p.refreshing}
      onRefresh={p.onRefresh}
      header={
        <AppHeader
          brand
          eyebrow={r ? `Tier ${r.tier} rider` : "Rider"}
          title={
            p.online ? "You're online" : r && !r.kycApproved ? "Not verified yet" : "You're offline"
          }
          right={
            r ? (
              <OnlineToggle
                online={p.online}
                busy={p.busy === "online"}
                disabled={!p.canGoOnline}
                onChange={p.onToggleOnline}
              />
            ) : undefined
          }
        >
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <StatTile label="Available to front" value={p.availablePhp != null ? peso(p.availablePhp) : "—"} accent />
            <StatTile label="Tier cap" value={p.capPhp != null ? peso(p.capPhp) : "—"} />
          </View>
        </AppHeader>
      }
      bottomBar={
        // Shown to every rider with a profile, so one whose KYC is reopened
        // mid-delivery can still reach the job and settle the cash.
        r ? (
          <BottomBar>
            <KitButton label={r.kycApproved ? "Incoming jobs" : "My jobs"} icon="flash" onPress={p.onOpenJobs} />
          </BottomBar>
        ) : undefined
      }
    >
      {p.error ? <Notice key="error">{p.error}</Notice> : null}

      {r && !r.kycApproved ? (
        <Card key="kyc" flush>
          <ListRow
            icon="shield-checkmark-outline"
            iconTone="coral"
            label={kycLabelFor(r.kycStatus)}
            detail="You can go online once verification is approved."
            divider={false}
            onPress={p.onOpenReview}
          />
        </Card>
      ) : null}

      {r && r.kycApproved ? (
        <Section key="credit" title="Commission credit" hint="Prepaid. Norte takes its commission from this when you deliver.">
          <Card flush>
            <ListRow
              icon="wallet-outline"
              iconTone="coral"
              label={p.credit ? pesoFromCentavos(p.credit.availableCentavos) : "—"}
              detail={p.credit ? creditSummaryDetail(p.credit) : "Couldn't load your credit. Pull down to refresh."}
              divider={false}
              onPress={p.onOpenCredit}
              right={<Text style={{ ...type.label, color: color.blue }}>Top up</Text>}
            />
          </Card>
          {p.credit && needsCreditToGoOnline(p.credit) ? (
            <View style={{ marginTop: space.md }}>
              <Notice>{`Top up at least ${pesoFromCentavos(p.credit.minOnlineCentavos)} of credit to go online.`}</Notice>
            </View>
          ) : null}
        </Section>
      ) : null}

      {r ? (
        <Section key="cash" title="Cash on hand" hint="What you're carrying now to front Pabili orders.">
          <Card style={{ gap: space.md }}>
            <TextField
              prefix="₱"
              keyboardType="decimal-pad"
              value={p.cashInput}
              onChangeText={p.onCashInput}
              placeholder={`Up to ${p.capPhp?.toLocaleString("en-PH") ?? ""}`}
              accessibilityLabel="Cash on hand in pesos"
              editable={r.kycApproved}
              error={cashError}
              hint={
                !r.kycApproved
                  ? "You can set this once you're verified."
                  : p.capPhp != null
                    ? `Your tier caps this at ${peso(p.capPhp)}.`
                    : undefined
              }
            />
            <KitButton
              variant="outline"
              label="Save cash on hand"
              onPress={p.onSaveCash}
              loading={p.busy === "cash"}
              disabled={!r.kycApproved || cashText === "" || !!cashError}
            />
            {p.cashNote ? <Notice tone="info">{p.cashNote}</Notice> : null}
          </Card>
        </Section>
      ) : null}

      {r ? (
        <Section key="services" title="Services" hint="You're only matched to jobs for services you keep on.">
          <Card flush>
            <ListRow
              icon="basket-outline"
              label="Pabili"
              detail="Buy items for customers"
              right={
                <Switch
                  {...switchColors}
                  accessibilityLabel="Pabili"
                  value={r.pabiliEnabled}
                  onValueChange={(v) => p.onToggleService("pabili", v)}
                  disabled={p.busy === "services"}
                />
              }
            />
            <ListRow
              icon="cube-outline"
              label="Padeliver"
              detail="Pick up and deliver"
              divider={false}
              right={
                <Switch
                  {...switchColors}
                  accessibilityLabel="Padeliver"
                  value={r.padeliverEnabled}
                  onValueChange={(v) => p.onToggleService("padeliver", v)}
                  disabled={p.busy === "services"}
                />
              }
            />
          </Card>
          {!r.pabiliEnabled && !r.padeliverEnabled ? (
            <View style={{ marginTop: space.md }}>
              <Notice>Both services are off, so you won&apos;t be matched to any job.</Notice>
            </View>
          ) : null}
        </Section>
      ) : null}

      {r ? (
        <Section key="location" title="Location" hint="Shared only while you're online.">
          <Card flush>
            <ListRow
              icon="navigate-outline"
              label="Last sent"
              detail={formatLocationTime(p.lastLocationAt)}
              divider={false}
              right={
                <KitButton variant="quiet" label="Refresh" onPress={p.onRefreshLocation} loading={p.busy === "loc"} />
              }
            />
          </Card>
          {p.locationNote ? (
            <View style={{ marginTop: space.md }}>
              <Notice tone="info">{p.locationNote}</Notice>
            </View>
          ) : null}
        </Section>
      ) : null}

      <AccountCard key="account" {...p.account} />
    </AppScreen>
  );
}
