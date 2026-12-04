import {
  ErrandStatus,
  RequestKind,
  formatPlace,
  phpToCentavos,
  quoteIsFresh,
  resolveSettlementMode,
  type LatLng,
} from "@norte/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking } from "react-native";

import { CustomerHomeView } from "@/features/customer/CustomerHomeView";
import type { StoreMode } from "@/features/customer/DeliverySection";
import { PinPickerModal } from "@/features/map/PinPickerModal";
import { usePabiliList } from "@/features/stores/pabili-list";
import { useCustomerPlace } from "@/lib/customer-place-context";
import {
  quoteDelivery,
  quoteRiderFees,
  selectRiderAtFee,
  type DeliveryQuote,
} from "@/lib/delivery-quote";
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

/** Wait this long after a pin moves before asking for a new fee. */
const QUOTE_DEBOUNCE_MS = 400;

export default function PabiliRequestScreen() {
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

  // F3.3 — pins and the server's fee
  const [dropoffPin, setDropoffPin] = useState<LatLng | null>(place?.location ?? null);
  const [storeMode, setStoreMode] = useState<StoreMode>("any");
  const [storePin, setStorePin] = useState<LatLng | null>(null);
  const [picking, setPicking] = useState<"dropoff" | "pickup" | null>(null);
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const quoteSeq = useRef(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<ErrandRow | null>(null);
  const [riders, setRiders] = useState<NearbyRider[] | null>(null);
  const [matching, setMatching] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [riderError, setRiderError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [receipt, setReceipt] = useState<ErrandReceiptRow | null>(null);

  // The saved place loads after the first render: use its pin if none is set yet.
  useEffect(() => {
    if (place?.location) setDropoffPin((current) => current ?? place.location);
  }, [place]);

  const storeReady = storeMode === "any" || storePin != null;

  /** Ask the server for a fee; only the newest request's answer is kept. */
  const requestQuote = useCallback(async (): Promise<DeliveryQuote | null> => {
    if (!dropoffPin || !storeReady) return null;
    const seq = ++quoteSeq.current;
    setQuoting(true);
    setQuoteError(null);
    const result = await quoteDelivery({
      kind: RequestKind.Pabili,
      dropoff: dropoffPin,
      pickup: storeMode === "pin" ? storePin : null,
    });
    if (seq !== quoteSeq.current) return null;
    setQuoting(false);
    if (result.error || !result.quote) {
      setQuote(null);
      setQuoteError(result.error ?? "We couldn't work out the delivery fee. Please try again.");
      return null;
    }
    setQuote(result.quote);
    return result.quote;
  }, [dropoffPin, storeMode, storePin, storeReady]);

  // A pin or the store choice changed: the old fee no longer applies.
  useEffect(() => {
    quoteSeq.current++;
    setQuote(null);
    setQuoteError(null);
    setQuoting(false);
    if (!dropoffPin || !storeReady) return;
    const timer = setTimeout(() => void requestQuote(), QUOTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [dropoffPin, storeReady, requestQuote]);

  const loadRiders = useCallback(async (errand: ErrandRow) => {
    setMatching(true);
    setRiderError(null);
    setRiders(null);

    // Riders near the store (or the drop-off); the phone's GPS only for older errands.
    let origin: LatLng | null = errand.pickupPoint ?? errand.dropoffPoint;
    if (!origin) {
      const gps = await readRiderGps();
      if (!gps.coords) {
        setMatching(false);
        setRiderError(gps.error ?? "We couldn't get your location. Please try again.");
        return;
      }
      origin = gps.coords;
    }

    const [result, fees] = await Promise.all([
      matchNearbyRiders({
        lng: origin.lng,
        lat: origin.lat,
        kind: errand.kind,
        settlementMode: errand.settlementMode,
        estimatedGoodsCentavos: errand.estimatedGoodsCentavos,
      }),
      errand.fareBasis === "rider_store_dropoff" ? quoteRiderFees(errand.id) : Promise.resolve(null),
    ]);
    setMatching(false);

    if (result.error) {
      setRiderError(result.error);
      return;
    }
    if (fees?.error) {
      setRiderError(fees.error);
      return;
    }
    let list = result.riders ?? [];
    if (fees?.fees) {
      // Rider basis: only riders the server priced can be picked, at that fee.
      const byRider = new Map(fees.fees.map((f) => [f.riderId, f]));
      list = list.flatMap((r) => {
        const fee = byRider.get(r.riderId);
        return fee ? [{ ...r, feeCentavos: fee.feeCentavos, feeQuoteId: fee.quoteId }] : [];
      });
    }
    setRiders(list);
  }, []);

  useEffect(() => {
    if (!created || created.status !== ErrandStatus.AwaitingRider) return;
    void loadRiders(created);
  }, [created, loadRiders]);

  async function onSelectRider(riderId: string) {
    if (!created) return;
    const rider = riders?.find((r) => r.riderId === riderId);
    setSelectingId(riderId);
    setRiderError(null);
    const result = rider?.feeQuoteId
      ? await selectRiderAtFee(created.id, rider.feeQuoteId)
      : await selectRider(created.id, riderId);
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
      setRiderError(result.error ?? "We couldn't open the receipt. Please try again.");
      return;
    }
    await Linking.openURL(result.url);
  }

  async function onCreate() {
    const text = description.trim();
    const landmark = dropoff.trim();
    const budgetPhp = Number.parseFloat(budget.replace(/,/g, ""));

    if (text.length < 3) {
      setError("Tell us what to buy, at least 3 characters, e.g. \"2 kg rice\".");
      return;
    }
    if (!Number.isFinite(budgetPhp) || budgetPhp <= 0) {
      setError("Add an estimated budget in pesos so we can match a rider who can front it.");
      return;
    }
    if (!dropoffPin) {
      setError("Pin your drop-off on the map so we can work out the delivery fee.");
      return;
    }
    if (!storeReady) {
      setError("Pin the store on the map, or choose \"Any nearby store\".");
      return;
    }
    if (!landmark) {
      setError("Add a drop-off landmark so your rider can find the exact door.");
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
    // A quote lasts 10 minutes and works once: get a fresh one if needed.
    const usable = quote && quoteIsFresh(quote.expiresAt) ? quote : await requestQuote();
    if (!usable) {
      setBusy(false);
      setError("The delivery fee isn't ready yet. Check the Delivery section and try again.");
      return;
    }
    const result = await createPabiliErrand({
      quoteId: usable.id,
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
      // The quote may be spent or stale now; price again for the next try.
      setQuote(null);
      void requestQuote();
      return;
    }
    setCreated(result.errand ?? null);
    list.clear();
    setReceipt(null);
    setDescription("");
    setBudget("");
    setDropoff(savedDropoff);
    setPickupHint("");
    setStorePin(null);
    setStoreMode("any");
    setQuote(null);
  }

  return (
    <>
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
        delivery={{
          dropoffPin,
          storeMode,
          storePin,
          onStoreMode: (mode) => {
            setStoreMode(mode);
            if (mode === "pin" && !storePin) setPicking("pickup");
          },
          onPickDropoff: () => setPicking("dropoff"),
          onPickStore: () => setPicking("pickup"),
          quote,
          quoting,
          quoteError,
          onRetryQuote: () => void requestQuote(),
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
      <PinPickerModal
        visible={picking != null}
        kind={picking ?? "dropoff"}
        title={picking === "pickup" ? "Pin the store" : "Pin your drop-off"}
        initial={picking === "pickup" ? (storePin ?? dropoffPin) : dropoffPin}
        onClose={() => setPicking(null)}
        onConfirm={(point) => {
          if (picking === "pickup") setStorePin(point);
          else setDropoffPin(point);
          setPicking(null);
        }}
      />
    </>
  );
}
