import {
  ErrandStatus,
  RequestKind,
  formatPlace,
  phpToCentavos,
  resolveSettlementMode,
} from "@norte/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking } from "react-native";

import { CustomerHomeView } from "@/features/customer/CustomerHomeView";
import { usePabiliList } from "@/features/stores/pabili-list";
import { useAuth } from "@/lib/auth-context";
import { useCustomerPlace } from "@/lib/customer-place-context";
import {
  fetchErrandReceipt,
  receiptSignedUrl,
  type ErrandReceiptRow,
} from "@/lib/errand-receipts";
import {
  createPabiliErrand,
  fetchErrand,
  matchNearbyRiders,
  selectRider,
  type ErrandRow,
  type NearbyRider,
  type PabiliCategory,
} from "@/lib/errands";
import { readRiderGps } from "@/lib/rider-location";

export default function PabiliRequestScreen() {
  const { user, signOut } = useAuth();
  const list = usePabiliList();
  const params = useLocalSearchParams<{ store?: string }>();
  // Prefill from the store page's Pabili list, when there is one.
  const fromList = list.count > 0;
  const [description, setDescription] = useState(() => (fromList ? list.describe() : ""));
  const [category, setCategory] = useState<PabiliCategory>(() => list.store?.category ?? "grocery");
  const [budget, setBudget] = useState(() => (fromList ? String(list.approxTotalPhp) : ""));
  const { place } = useCustomerPlace();
  const savedDropoff = place ? formatPlace(place) : "";
  const [dropoff, setDropoff] = useState(savedDropoff);
  const [pickupHint, setPickupHint] = useState(() =>
    fromList ? (list.store?.name ?? "") : (params.store ?? ""),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<ErrandRow | null>(null);
  const [riders, setRiders] = useState<NearbyRider[] | null>(null);
  const [matching, setMatching] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [riderError, setRiderError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [receipt, setReceipt] = useState<ErrandReceiptRow | null>(null);

  const loadRiders = useCallback(async (errand: ErrandRow) => {
    setMatching(true);
    setRiderError(null);
    setRiders(null);

    const gps = await readRiderGps();
    if (!gps.coords) {
      setMatching(false);
      setRiderError(gps.error ?? "Location unavailable.");
      return;
    }

    const result = await matchNearbyRiders({
      lng: gps.coords.lng,
      lat: gps.coords.lat,
      kind: errand.kind,
      settlementMode: errand.settlementMode,
      estimatedGoodsCentavos: errand.estimatedGoodsCentavos,
    });
    setMatching(false);

    if (result.error) {
      setRiderError(result.error);
      return;
    }
    setRiders(result.riders ?? []);
  }, []);

  useEffect(() => {
    if (!created || created.status !== ErrandStatus.AwaitingRider) return;
    void loadRiders(created);
  }, [created, loadRiders]);

  async function onSelectRider(riderId: string) {
    if (!created) return;
    setSelectingId(riderId);
    setRiderError(null);
    const result = await selectRider(created.id, riderId);
    setSelectingId(null);
    if (result.error) {
      setRiderError(result.error);
      return;
    }
    if (result.errand) {
      setCreated(result.errand);
      setRiders(null);
    }
  }

  async function onRefreshStatus() {
    if (!created) return;
    setRefreshing(true);
    setRiderError(null);
    const result = await fetchErrand(created.id);
    setRefreshing(false);
    if (result.error) {
      setRiderError(result.error);
      return;
    }
    if (!result.errand) return;
    setCreated(result.errand);

    if (
      result.errand.kind === RequestKind.Pabili &&
      (result.errand.status === ErrandStatus.InTransit ||
        result.errand.status === ErrandStatus.Delivered)
    ) {
      const receiptResult = await fetchErrandReceipt(result.errand.id);
      if (!receiptResult.error) {
        setReceipt(receiptResult.receipt ?? null);
      }
    }
  }

  async function onOpenReceipt() {
    if (!receipt) return;
    const result = await receiptSignedUrl(receipt.storagePath);
    if (result.error || !result.url) {
      setRiderError(result.error ?? "Could not open the receipt.");
      return;
    }
    await Linking.openURL(result.url);
  }

  async function onCreate() {
    const text = description.trim();
    const landmark = dropoff.trim();
    const budgetPhp = Number.parseFloat(budget.replace(/,/g, ""));

    if (text.length < 3) {
      setError("Tell us what to buy — at least 3 characters, e.g. \"2 kg rice\".");
      return;
    }
    if (!Number.isFinite(budgetPhp) || budgetPhp <= 0) {
      setError("Add an estimated budget in pesos so we can match a rider who can front it.");
      return;
    }
    if (!landmark) {
      setError("Add a drop-off landmark so your rider can find you.");
      return;
    }

    // F2.4 (settlement mode UI) lands later; the pilot default is rider-fronts-COD.
    const settlementMode = resolveSettlementMode({
      requestKind: RequestKind.Pabili,
      estimatedGoodsPhp: budgetPhp,
      riderAvailableFloatPhp: Number.POSITIVE_INFINITY,
      requiresAdvancePayment: false,
      customerPrefersPrefund: false,
    });

    setBusy(true);
    setError(null);
    const result = await createPabiliErrand({
      description: text,
      category,
      estimatedGoodsCentavos: phpToCentavos(budgetPhp),
      dropoffLandmark: landmark,
      pickupHint: pickupHint.trim() || undefined,
      settlementMode,
    });
    setBusy(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    setCreated(result.errand ?? null);
    list.clear();
    setReceipt(null);
    setDescription("");
    setBudget("");
    setDropoff(savedDropoff);
    setPickupHint("");
  }

  return (
    <CustomerHomeView
      onBack={() => router.back()}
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
      errand={created}
      receipt={receipt}
      riders={riders}
      matching={matching}
      selectingId={selectingId}
      busy={busy}
      refreshing={refreshing}
      error={error}
      riderError={riderError}
      onCreate={() => void onCreate()}
      onRefreshStatus={() => void onRefreshStatus()}
      onOpenReceipt={() => void onOpenReceipt()}
      onSelectRider={(id) => void onSelectRider(id)}
      onReloadRiders={() => created && void loadRiders(created)}
    />
  );
}
