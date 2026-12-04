import { KycStatus, tierCapForVehicle, VehicleTier } from "@norte/shared";
import { router, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { RiderHomeView } from "@/features/rider/RiderHomeView";
import { SAMPLE_PHONE } from "@/prototype/mocks";

/** Rider home with sample data; nothing is sent anywhere. */
export default function RiderPrototype() {
  const tier = VehicleTier.MotoFleet;
  const cap = tierCapForVehicle(tier);
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [cashInput, setCashInput] = useState("1200");
  const [declared, setDeclared] = useState(1200);
  const [pabili, setPabili] = useState(true);
  const [padeliver, setPadeliver] = useState(true);
  const [lastLocationAt, setLastLocationAt] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (ms: number, fn: () => void) => {
    timers.current.push(setTimeout(fn, ms));
  };
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  return (
    <RiderHomeView
      rider={{
        tier,
        kycStatus: KycStatus.Approved,
        kycApproved: true,
        pabiliEnabled: pabili,
        padeliverEnabled: padeliver,
      }}
      online={online}
      canGoOnline
      busy={busy}
      availablePhp={Math.min(declared, cap)}
      credit={{ availableCentavos: 30_000, heldCentavos: 0, minOnlineCentavos: 20_000, pendingTopupCentavos: 0 }}
      onOpenCredit={() => undefined}
      capPhp={cap}
      cashInput={cashInput}
      onCashInput={setCashInput}
      lastLocationAt={lastLocationAt}
      locationNote={note}
      cashNote={null}
      error={null}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        later(700, () => setRefreshing(false));
      }}
      onToggleOnline={(next) => {
        setBusy("online");
        later(700, () => {
          setBusy(null);
          setOnline(next);
          if (next) setLastLocationAt(new Date().toISOString());
          setNote(next ? "You're visible to customers while online." : "Offline — your location no longer updates.");
        });
      }}
      onSaveCash={() => {
        setBusy("cash");
        later(600, () => {
          setBusy(null);
          const n = Number.parseFloat(cashInput.replace(/,/g, ""));
          if (Number.isFinite(n) && n >= 0) setDeclared(n);
        });
      }}
      onToggleService={(kind, next) => (kind === "pabili" ? setPabili(next) : setPadeliver(next))}
      onRefreshLocation={() => {
        setBusy("loc");
        later(700, () => {
          setBusy(null);
          setLastLocationAt(new Date().toISOString());
          setNote(online ? "Updated (±12 m)." : "Go online first to share your location with customers.");
        });
      }}
      onOpenJobs={() => router.push("/prototype/jobs" as Href)}
      onOpenReview={() => router.push("/onboarding/review" as Href)}
      account={{ phone: SAMPLE_PHONE, onSignOut: () => router.replace("/prototype" as Href) }}
    />
  );
}
