import { ErrandStatus, phpToCentavos } from "@norte/shared";
import { router, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { CustomerHomeView } from "@/features/customer/CustomerHomeView";
import type { ErrandReceiptRow } from "@/lib/errand-receipts";
import type { ErrandRow, NearbyRider, PabiliCategory } from "@/lib/errands";
import {
  CUSTOMER_FLOW,
  SAMPLE_PHONE,
  SAMPLE_RECEIPT,
  SAMPLE_RIDERS,
  sampleErrand,
} from "@/prototype/mocks";

/** Customer home with sample data; timers stand in for the server. */
export default function CustomerPrototype() {
  const [description, setDescription] = useState("2 kg rice, 1 dozen eggs, 1 L cooking oil");
  const [category, setCategory] = useState<PabiliCategory>("grocery");
  const [budget, setBudget] = useState("850");
  const [dropoff, setDropoff] = useState("Blue gate beside Bogo Plaza, Poblacion");
  const [pickupHint, setPickupHint] = useState("Gaisano Bogo grocery");
  const [errand, setErrand] = useState<ErrandRow | null>(null);
  const [riders, setRiders] = useState<NearbyRider[] | null>(null);
  const [receipt, setReceipt] = useState<ErrandReceiptRow | null>(null);
  const [matching, setMatching] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const later = (ms: number, fn: () => void) => {
    timers.current.push(setTimeout(fn, ms));
  };
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  function findRiders() {
    setMatching(true);
    setRiders(null);
    later(1400, () => {
      setMatching(false);
      setRiders(SAMPLE_RIDERS);
    });
  }

  function onCreate() {
    if (description.trim().length < 3) {
      setError("Tell us what to buy — at least 3 characters, e.g. \"2 kg rice\".");
      return;
    }
    const php = Number.parseFloat(budget.replace(/,/g, ""));
    if (!Number.isFinite(php) || php <= 0) {
      setError("Add an estimated budget in pesos so we can match a rider who can front it.");
      return;
    }
    setError(null);
    setBusy(true);
    later(700, () => {
      setBusy(false);
      setReceipt(null);
      setErrand(
        sampleErrand({
          description: description.trim(),
          dropoffLandmark: dropoff.trim() || "Bogo Plaza",
          pickupHint: pickupHint.trim() || null,
          estimatedGoodsCentavos: phpToCentavos(php),
        }),
      );
      findRiders();
    });
  }

  function onSelectRider(riderId: string) {
    setSelectingId(riderId);
    later(800, () => {
      setSelectingId(null);
      setRiders(null);
      // Walk the errand through the customer-facing statuses.
      CUSTOMER_FLOW.forEach((status, i) => {
        later(i * 2600, () => {
          setErrand((current) => (current ? { ...current, status } : current));
          if (status === ErrandStatus.InTransit) setReceipt(SAMPLE_RECEIPT);
        });
      });
    });
  }

  function onRefreshStatus() {
    setRefreshing(true);
    later(600, () => setRefreshing(false));
  }

  return (
    <CustomerHomeView
      form={{
        description,
        onDescription: setDescription,
        category,
        onCategory: setCategory,
        budget,
        onBudget: setBudget,
        dropoff,
        onDropoff: setDropoff,
        pickupHint,
        onPickupHint: setPickupHint,
      }}
      errand={errand}
      receipt={receipt}
      riders={riders}
      matching={matching}
      selectingId={selectingId}
      busy={busy}
      refreshing={refreshing}
      error={error}
      riderError={null}
      onCreate={onCreate}
      onRefreshStatus={onRefreshStatus}
      onOpenReceipt={() => setError(null)}
      onSelectRider={onSelectRider}
      onReloadRiders={findRiders}
    />
  );
}
