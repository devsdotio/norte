import { centavosToPhp, tierCapForVehicle } from "@norte/shared";
import { router, type Href } from "expo-router";
import { useState } from "react";
import { Switch, Text, View } from "react-native";

import {
  AppHeader,
  AppScreen,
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
import { RiderStatusChip } from "@/features/rider/RiderStatusChip";
import { formatLocationTime, kycLabelFor } from "@/features/rider/catalog";
import { creditSummaryDetail, needsCreditToGoOnline } from "@/features/rider/credit-catalog";
import { useRiderWork } from "@/features/rider/rider-work";
import { AccountCard } from "@/features/shared/AccountCard";
import { HelpSection } from "@/features/shared/ContactNorte";
import { peso, pesoFromCentavos } from "@/features/shared/money";
import { SideSwitchRow } from "@/features/shared/SideSwitchRow";
import { useAuth } from "@/lib/auth-context";
import { availableFloatPhp } from "@/lib/rider-presence";

const switchColors = {
  trackColor: { false: color.border, true: color.blue },
  thumbColor: color.white,
  ios_backgroundColor: color.border,
  // react-native-web reads the "on" knob colour from this web-only prop.
  ...({ activeThumbColor: color.white } as object),
};

/** Rider Account (F5.7): money to work with, services, location, app lock, switching to ordering, sign out. */
export default function RiderAccountScreen() {
  const { user, profile: person, signOut } = useAuth();
  const work = useRiderWork();
  const { profile, presence, credit } = work;

  // What is being typed; null shows the saved amount.
  const [cashDraft, setCashDraft] = useState<string | null>(null);
  const [cashNote, setCashNote] = useState<string | null>(null);
  const [cashError, setCashError] = useState<string | null>(null);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [locationNote, setLocationNote] = useState<string | null>(null);

  const tier = profile?.vehicleTier ?? null;
  const cap = tier != null ? tierCapForVehicle(tier) : null;
  const toFront = presence && tier != null ? availableFloatPhp(presence, tier) : null;
  // Not approved any more, only finishing a job: nothing here that brings new work.
  const approved = work.area === "home" && profile != null;

  const cashInput = cashDraft ?? (presence ? String(centavosToPhp(presence.declaredCashCentavos)) : "");
  const cashText = cashInput.replace(/,/g, "").trim();
  const cashAmount = Number(cashText);
  // Check the amount as it's typed, not after saving (error prevention).
  const cashProblem =
    cashText !== "" && (!Number.isFinite(cashAmount) || cashAmount < 0)
      ? "Enter an amount in pesos."
      : cap != null && cashAmount > cap
        ? `Your tier caps cash on hand at ${peso(cap)}.`
        : null;

  async function onSaveCash() {
    setCashNote(null);
    setCashError(null);
    const result = await work.saveCash(cashAmount);
    if (result.error) {
      setCashError(result.error);
      return;
    }
    setCashDraft(null);
    setCashNote(`Saved. You're carrying ${peso(cashAmount)}.`);
  }

  async function onService(kind: "pabili" | "padeliver", next: boolean) {
    setServiceError((await work.toggleService(kind, next)).error ?? null);
  }

  // Sign-out takes an online rider offline first, but never waits on it (`signOutSteps`): without signal the
  // phone still signs out. A rider who sends no location is offered no jobs after 10 minutes and is switched
  // offline after 30 (`expire_stale_jobs`).
  async function onSignOut() {
    await signOut();
  }

  return (
    <AppScreen
      pinHeader
      refreshing={work.refreshing}
      onRefresh={() => void work.refresh()}
      header={
        <AppHeader
          tone="blue"
          right={work.online == null ? undefined : <RiderStatusChip online={work.online} />}
          eyebrow={tier != null ? `Tier ${tier} rider` : "Rider"}
          title={person?.displayName.trim() || "Account"}
        >
          {approved ? (
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <StatTile tone="blue" icon="cash-outline" label="Cash you can front" value={toFront != null ? peso(toFront) : "—"} />
              <StatTile tone="blue" icon="card-outline" label="Commission credit" value={credit ? pesoFromCentavos(credit.availableCentavos) : "—"} />
            </View>
          ) : null}
        </AppHeader>
      }
    >
      {profile && !approved ? (
        <Notice key="kyc">{`${kycLabelFor(profile.kycStatus)}. You can still finish the job you have.`}</Notice>
      ) : null}

      {approved ? (
        <Section
          key="credit"
          title="Commission credit"
          hint="Prepaid. Norte takes its commission from this when you deliver."
        >
          <Card flush>
            <ListRow
              icon="wallet-outline"
              label={credit ? pesoFromCentavos(credit.availableCentavos) : "—"}
              detail={credit ? creditSummaryDetail(credit) : "Couldn't load your credit. Pull down to refresh."}
              divider={false}
              onPress={() => router.push("/(rider)/credit" as Href)}
              right={<Text style={{ ...type.label, color: color.blue }}>Top up</Text>}
            />
          </Card>
          {credit && needsCreditToGoOnline(credit) ? (
            <View style={{ marginTop: space.md }}>
              <Notice>{`Top up at least ${pesoFromCentavos(credit.minOnlineCentavos)} of credit to go online.`}</Notice>
            </View>
          ) : null}
        </Section>
      ) : null}

      {approved ? (
        <Section key="cash" title="Cash on hand" hint="What you're carrying now to front Pabili orders.">
          <Card style={{ gap: space.md }}>
            <TextField
              prefix="₱"
              keyboardType="decimal-pad"
              value={cashInput}
              onChangeText={(text) => {
                setCashDraft(text);
                setCashNote(null);
                setCashError(null);
              }}
              placeholder={cap != null ? `Up to ${cap.toLocaleString("en-PH")}` : undefined}
              accessibilityLabel="Cash on hand in pesos"
              error={cashProblem ?? undefined}
              hint={cap != null ? `Your tier caps this at ${peso(cap)}.` : undefined}
            />
            <KitButton
              variant="outline"
              label="Save cash on hand"
              onPress={() => void onSaveCash()}
              loading={work.busy === "cash"}
              disabled={cashText === "" || cashProblem != null}
            />
            {cashError ? <Notice>{cashError}</Notice> : null}
            {cashNote ? <Notice tone="info">{cashNote}</Notice> : null}
          </Card>
        </Section>
      ) : null}

      {approved && profile ? (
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
                  value={profile.pabiliEnabled}
                  onValueChange={(v) => void onService("pabili", v)}
                  disabled={work.busy === "services"}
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
                  value={profile.padeliverEnabled}
                  onValueChange={(v) => void onService("padeliver", v)}
                  disabled={work.busy === "services"}
                />
              }
            />
          </Card>
          {serviceError || (!profile.pabiliEnabled && !profile.padeliverEnabled) ? (
            <View style={{ marginTop: space.md }}>
              <Notice>{serviceError ?? "Both services are off, so you won't be matched to any job."}</Notice>
            </View>
          ) : null}
        </Section>
      ) : null}

      {approved ? (
        <Section key="location" title="Location" hint="Shared only while you're online.">
          <Card flush>
            <ListRow
              icon="navigate-outline"
              label="Last sent"
              detail={formatLocationTime(presence?.lastLocationAt ?? null)}
              divider={false}
              right={
                <KitButton
                  variant="quiet"
                  label="Send now"
                  onPress={() => void work.sendLocation().then(setLocationNote)}
                  loading={work.busy === "loc"}
                />
              }
            />
          </Card>
          {work.locationProblem || locationNote ? (
            <View style={{ marginTop: space.md }}>
              <Notice tone="info">{work.locationProblem ?? locationNote ?? ""}</Notice>
            </View>
          ) : null}
        </Section>
      ) : null}

      <AccountCard
        key="account"
        phone={user?.phone}
        fallback={user?.id}
        onSignOut={() => void onSignOut()}
        switchRow={<SideSwitchRow />}
      />
      <HelpSection key="help" />
    </AppScreen>
  );
}
