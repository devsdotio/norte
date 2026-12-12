import { KycStatus, PHASE1_BOGO, centavosToPhp, tierCapForVehicle, type VehicleTier } from "@norte/shared";
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useState } from "react";

import { RiderHomeView } from "@/features/rider/RiderHomeView";
import { alertNewPick, usePickAlert } from "@/features/rider/use-pick-alert";
import { SideSwitchRow } from "@/features/shared/SideSwitchRow";
import { useAuth } from "@/lib/auth-context";
import { haptics } from "@/lib/haptics";
import { fetchCreditSummary, type CreditSummary } from "@/lib/rider-credit";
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
import { useRiderArea } from "@/lib/use-rider-area";
import { useRiderLocationSync } from "@/lib/use-rider-location-sync";

export default function RiderHomeScreen() {
  const { user, signOut } = useAuth();
  const [profile, setProfile] = useState<RiderProfileRow | null>(null);
  const [presence, setPresence] = useState<RiderPresenceRow | null>(null);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [credit, setCredit] = useState<CreditSummary | null>(null);
  const [cashInput, setCashInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const [cashNote, setCashNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Home is for approved riders only; others go to review (or jobs, to finish an errand).
  const allowed = useRiderArea(user?.id, ["home"]);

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
    // Credit on its own: if it can't load, the rest of Home still works.
    try {
      setCredit(await fetchCreditSummary());
    } catch {
      setCredit(null);
    }
  }, [user]);

  // Reload on focus too, so the balance is fresh after the Credit screen.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const online = presence?.online ?? false;
  const kycApproved = profile?.kycStatus === KycStatus.Approved;
  const canGoOnline = kycApproved && zoneId != null;

  const onLocationSyncError = useCallback((msg: string) => {
    setLocationNote(msg);
  }, []);

  useRiderLocationSync(online && canGoOnline, onLocationSyncError);

  // F5.6 — a customer picked this rider: buzz and open Jobs to confirm in time.
  usePickAlert(online && canGoOnline ? user?.id : null, () => {
    alertNewPick();
    // navigate, not push: Home stays under Jobs, so a second pick must not stack another Jobs.
    router.navigate("/jobs" as Href);
  });

  async function onPullRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  async function onSaveCash() {
    setBusy("cash");
    setError(null);
    setCashNote(null);
    const amount = Number.parseFloat(cashInput.replace(/,/g, ""));
    const result = await declareRiderCashPhp(amount);
    setBusy(null);
    if (result.error) {
      haptics.error();
      setError(result.error);
      return;
    }
    haptics.success();
    if (result.presence) setPresence(result.presence);
    setCashNote(`Saved. You're carrying ₱${amount.toLocaleString("en-PH")}.`);
  }

  async function refreshLocationNow() {
    setBusy("loc");
    setLocationNote(null);
    const gps = await readRiderGps();
    if (!gps.coords) {
      setBusy(null);
      setLocationNote(gps.error ?? "We couldn't find your location. Check that location is turned on.");
      return;
    }
    if (!online) {
      setBusy(null);
      setLocationNote("Go online first to share your location with customers.");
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
          ? `Updated (±${Math.round(acc)} m). Refreshes every ${PHASE1_BOGO.riderLocationRefreshSeconds}s while online.`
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
        setLocationNote("You're visible to customers while online.");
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
      setLocationNote("Offline — your location no longer updates.");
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
  const cap = tier != null ? tierCapForVehicle(tier) : null;

  if (!allowed) return null;

  return (
    <RiderHomeView
      rider={
        profile && tier != null
          ? {
              tier,
              kycStatus: profile.kycStatus,
              kycApproved,
              pabiliEnabled: profile.pabiliEnabled,
              padeliverEnabled: profile.padeliverEnabled,
            }
          : null
      }
      online={online}
      canGoOnline={canGoOnline}
      busy={busy}
      availablePhp={available}
      credit={credit}
      onOpenCredit={() => router.push("/credit" as Href)}
      capPhp={cap}
      cashInput={cashInput}
      lastLocationAt={presence?.lastLocationAt ?? null}
      locationNote={locationNote}
      cashNote={cashNote}
      onCashInput={(v) => {
        setCashInput(v);
        setCashNote(null);
      }}
      error={error}
      refreshing={refreshing}
      onRefresh={() => void onPullRefresh()}
      onToggleOnline={(v) => void onToggleOnline(v)}
      onSaveCash={() => void onSaveCash()}
      onToggleService={(kind, v) => void onToggleService(kind, v)}
      onRefreshLocation={() => void refreshLocationNow()}
      onOpenJobs={() => router.push("/jobs" as Href)}
      onOpenReview={() => router.push("/onboarding/review" as Href)}
      account={{
        phone: user?.phone,
        fallback: user?.id,
        onSignOut: () => void onSignOut(),
        switchRow: <SideSwitchRow />,
      }}
    />
  );
}
