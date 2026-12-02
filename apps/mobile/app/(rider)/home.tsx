import {
  KycStatus,
  PHASE1_BOGO,
  centavosToPhp,
  tierCapForVehicle,
  type VehicleTier,
} from "@norte/shared";
import { router, type Href } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Switch, Text, View } from "react-native";

import { Button, ErrorText, Field, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { readRiderGps } from "@/lib/rider-location";
import {
  availableFloatPhp,
  declareRiderCashPhp,
  fetchBogoZoneId,
  fetchOwnRiderPresence,
  pushRiderLocation,
  setRiderOnline,
  type RiderPresenceRow,
} from "@/lib/rider-presence";
import {
  fetchOwnRiderProfile,
  setRiderServiceToggles,
  type RiderProfileRow,
} from "@/lib/rider-profile";
import { useRiderLocationSync } from "@/lib/use-rider-location-sync";

function formatLocationTime(iso: string | null): string {
  if (!iso) return "Not set — go online or tap refresh";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
}

function kycLabelFor(status: KycStatus | undefined): string {
  switch (status) {
    case KycStatus.Approved:
      return "Approved";
    case KycStatus.Pending:
      return "Submitted — pending admin review";
    case KycStatus.Resubmit:
      return "Documents need a fix";
    case KycStatus.Rejected:
      return "Rejected — check the review screen";
    case KycStatus.Suspended:
      return "Suspended — contact Norte support";
    default:
      return "Not submitted yet";
  }
}

export default function RiderHomeScreen() {
  const { user, signOut } = useAuth();
  const [profile, setProfile] = useState<RiderProfileRow | null>(null);
  const [presence, setPresence] = useState<RiderPresenceRow | null>(null);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [cashInput, setCashInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const [prof, pres, zone] = await Promise.all([
        fetchOwnRiderProfile(user.id),
        fetchOwnRiderPresence(user.id),
        fetchBogoZoneId(),
      ]);
      setProfile(prof);
      setPresence(pres);
      setZoneId(zone);
      if (pres) {
        setCashInput(String(centavosToPhp(pres.declaredCashCentavos)));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load");
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const online = presence?.online ?? false;
  const kycApproved = profile?.kycStatus === KycStatus.Approved;
  const canGoOnline = kycApproved && zoneId != null;

  const onLocationSyncError = useCallback((msg: string) => {
    setLocationNote(msg);
  }, []);

  useRiderLocationSync(online && canGoOnline, onLocationSyncError);

  async function onSaveCash() {
    setBusy("cash");
    setError(null);
    const amount = Number.parseFloat(cashInput.replace(/,/g, ""));
    const result = await declareRiderCashPhp(amount);
    setBusy(null);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.presence) setPresence(result.presence);
  }

  async function refreshLocationNow() {
    setBusy("loc");
    setLocationNote(null);
    const gps = await readRiderGps();
    if (!gps.coords) {
      setBusy(null);
      setLocationNote(gps.error ?? "Could not read GPS");
      return;
    }
    if (!online) {
      setBusy(null);
      setLocationNote("Go online first to share location with customers.");
      return;
    }
    const result = await pushRiderLocation(gps.coords.lng, gps.coords.lat);
    setBusy(null);
    if (result.error) {
      setLocationNote(result.error);
      return;
    }
    if (result.presence) {
      setPresence(result.presence);
      const acc = gps.coords.accuracyMeters;
      setLocationNote(
        acc != null
          ? `Updated (±${Math.round(acc)} m). Auto refresh every ${PHASE1_BOGO.riderLocationRefreshSeconds}s while online.`
          : "Location updated.",
      );
    }
  }

  async function onToggleOnline(next: boolean) {
    if (!zoneId || !profile) return;
    setBusy("online");
    setError(null);
    setLocationNote(null);

    if (next) {
      const gps = await readRiderGps();
      if (!gps.coords) {
        setBusy(null);
        setError(gps.error ?? "Location required to go online.");
        return;
      }
      const result = await setRiderOnline({
        online: true,
        zoneId,
        lng: gps.coords.lng,
        lat: gps.coords.lat,
      });
      setBusy(null);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.presence) {
        setPresence(result.presence);
        setLocationNote("You are visible to customers while online.");
      }
      return;
    }

    const result = await setRiderOnline({ online: false, zoneId });
    setBusy(null);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.presence) {
      setPresence(result.presence);
      setLocationNote("Offline — location no longer updates.");
    }
  }

  async function onSignOut() {
    setError(null);
    if (online) {
      // Otherwise customers keep seeing a rider whose app is signed out.
      setBusy("signout");
      const result = await setRiderOnline({ online: false, zoneId: "" });
      setBusy(null);
      if (result.error) {
        setError(`Could not go offline: ${result.error}`);
        return;
      }
    }
    await signOut();
  }

  async function onToggleService(kind: "pabili" | "padeliver", next: boolean) {
    if (!profile) return;
    setBusy("services");
    setError(null);
    const result = await setRiderServiceToggles({
      pabiliEnabled: kind === "pabili" ? next : profile.pabiliEnabled,
      padeliverEnabled: kind === "padeliver" ? next : profile.padeliverEnabled,
    });
    setBusy(null);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.profile) setProfile(result.profile);
  }

  const tier = profile?.vehicleTier as VehicleTier | undefined;
  const available = presence && tier != null ? availableFloatPhp(presence, tier) : null;

  return (
    <Screen>
      <Title>Rider home</Title>
      <Subtitle>
        Declare cash, go online, and share location only while online (~
        {PHASE1_BOGO.riderLocationRefreshSeconds}s refresh + manual refresh).
      </Subtitle>

      <View style={{ marginBottom: 20 }}>
        {/* Typed routes regenerate on `expo start`; cast until .expo types include /jobs. */}
        <Button label="Incoming jobs" onPress={() => router.push("/jobs" as Href)} />
      </View>

      {error ? <ErrorText>{error}</ErrorText> : null}

      <View style={{ marginBottom: 16 }}>
        <Text style={{ color: "#94A3B8" }}>KYC</Text>
        <Text style={{ color: "#E2E8F0", fontSize: 16 }}>{kycLabelFor(profile?.kycStatus)}</Text>
        {profile && !kycApproved ? (
          <View style={{ marginTop: 8 }}>
            <Button
              label="Finish verification"
              variant="ghost"
              onPress={() => router.push("/onboarding/review" as Href)}
            />
          </View>
        ) : null}
      </View>

      {profile && tier != null ? (
        <>
          <View style={{ marginBottom: 20 }}>
            <Text style={{ color: "#94A3B8", marginBottom: 8 }}>Cash on hand (PHP)</Text>
            <Field
              keyboardType="decimal-pad"
              value={cashInput}
              onChangeText={setCashInput}
              placeholder={`Max ₱${tierCapForVehicle(tier).toLocaleString("en-PH")}`}
            />
            <View style={{ marginTop: 8 }}>
              <Button
                label="Save declared cash"
                onPress={() => void onSaveCash()}
                loading={busy === "cash"}
                disabled={!kycApproved}
              />
            </View>
            {presence ? (
              <Text style={{ color: "#94A3B8", marginTop: 8, fontSize: 13 }}>
                Available for jobs: ₱{available?.toLocaleString("en-PH") ?? "0"} (after reserves)
              </Text>
            ) : null}
          </View>

          <View
            style={{
              marginBottom: 20,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={{ color: "#E2E8F0", fontSize: 16, fontWeight: "600" }}>Online</Text>
              <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>
                {canGoOnline
                  ? "Customers see your approximate location only while online."
                  : "KYC must be approved before going online."}
              </Text>
            </View>
            <Switch
              value={online}
              onValueChange={(v) => void onToggleOnline(v)}
              disabled={!canGoOnline || busy === "online"}
            />
          </View>

          <View style={{ marginBottom: 20 }}>
            <Text style={{ color: "#E2E8F0", fontSize: 16, fontWeight: "600" }}>
              Services offered
            </Text>
            <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4, marginBottom: 8 }}>
              Matching only sends you jobs for the services you keep on.
            </Text>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 8,
              }}
            >
              <Text style={{ color: "#E2E8F0", fontSize: 16 }}>Pabili (pasabuy)</Text>
              <Switch
                value={profile.pabiliEnabled}
                onValueChange={(v) => void onToggleService("pabili", v)}
                disabled={busy === "services"}
              />
            </View>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingVertical: 8,
              }}
            >
              <Text style={{ color: "#E2E8F0", fontSize: 16 }}>Padeliver (pickup)</Text>
              <Switch
                value={profile.padeliverEnabled}
                onValueChange={(v) => void onToggleService("padeliver", v)}
                disabled={busy === "services"}
              />
            </View>
            {!profile.pabiliEnabled && !profile.padeliverEnabled ? (
              <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>
                Both services are off — you will not be matched to any job.
              </Text>
            ) : null}
          </View>

          <View style={{ marginBottom: 24 }}>
            <Text style={{ color: "#94A3B8" }}>Last location sent</Text>
            <Text style={{ color: "#E2E8F0", fontSize: 16, marginTop: 4 }}>
              {formatLocationTime(presence?.lastLocationAt ?? null)}
            </Text>
            {locationNote ? (
              <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 6 }}>{locationNote}</Text>
            ) : null}
            <View style={{ marginTop: 12 }}>
              <Button
                label="Refresh location now"
                variant="ghost"
                onPress={() => void refreshLocationNow()}
                loading={busy === "loc"}
              />
            </View>
          </View>
        </>
      ) : null}

      <Button
        label="Sign out"
        variant="ghost"
        onPress={() => void onSignOut()}
        loading={busy === "signout"}
      />
    </Screen>
  );
}
