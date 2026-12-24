import { ErrandStatus, phpToCentavos, type LatLng } from "@norte/shared";
import { useEffect, useRef, useState } from "react";

import { CustomerHomeView } from "@/features/customer/CustomerHomeView";
import type { StoreMode } from "@/features/customer/DeliverySection";
import { PinPickerModal } from "@/features/map/PinPickerModal";
import type { DeliveryQuote } from "@/lib/delivery-quote";
import type { ErrandReceiptRow } from "@/lib/errand-receipts";
import type { ErrandRow, NearbyRider, PabiliCategory } from "@/lib/errands";
import { PROTO_HANDOFF_CODE, PROTO_HANDOFF_MIN_GOODS_CENTAVOS } from "@/prototype/backend";
import {
  CUSTOMER_FLOW,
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
  // ADR-050/051: the prototype's code, and the rider "arriving" partway through the trip to the door.
  const [arrivedAt, setArrivedAt] = useState<string | null>(null);
  const [matching, setMatching] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // F7.3 — the stars given once the sample errand is delivered.
  const [myStars, setMyStars] = useState<number | null>(null);
  // F9.5 — the gallery's rider has had 3 errands with this customer, so "make them your suki" shows.
  const [isSuki, setIsSuki] = useState(false);
  const [rateBy] = useState(() => new Date(Date.now() + 7 * 24 * 3600_000).toISOString());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const sample = sampleErrand();
  const [dropoffPin, setDropoffPin] = useState<LatLng | null>(sample.dropoffPoint);
  const [storeMode, setStoreMode] = useState<StoreMode>("pin");
  const [storePin, setStorePin] = useState<LatLng | null>(sample.pickupPoint);
  const [picking, setPicking] = useState<"dropoff" | "pickup" | null>(null);
  // A fixed sample fee: this screen shows the layout, not pricing.
  const quote: DeliveryQuote | null =
    dropoffPin && (storeMode === "any" || storePin)
      ? {
          id: "demo-quote",
          feeCentavos: sample.deliveryFeeCentavos,
          serviceFeeCentavos: sample.serviceFeeCentavos,
          goodsCentavos: sample.estimatedGoodsCentavos,
          distanceMeters: storeMode === "pin" ? sample.distanceMeters : null,
          distanceSource: storeMode === "pin" ? "estimate" : "none",
          fareBasis: "store_to_dropoff",
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          discountCentavos: 0,
          voucherKind: null,
        }
      : null;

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
      setMyStars(null);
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
      setArrivedAt(null);
      // The trip to the door is longer, so the door card can be seen before it is delivered.
      let at = 0;
      CUSTOMER_FLOW.forEach((status, i) => {
        if (i > 0) at += CUSTOMER_FLOW[i - 1] === ErrandStatus.InTransit ? 9000 : 2600;
        later(at, () => {
          setErrand((current) => (current ? { ...current, status } : current));
          if (status === ErrandStatus.InTransit) {
            setReceipt(SAMPLE_RECEIPT);
            later(3000, () => setArrivedAt(new Date().toISOString()));
          }
        });
      });
    });
  }

  function onRefreshStatus() {
    setRefreshing(true);
    later(600, () => setRefreshing(false));
  }

  return (
    <>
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
      delivery={{
        dropoffPin,
        storeMode,
        storePin,
        onStoreMode: setStoreMode,
        onPickDropoff: () => setPicking("dropoff"),
        onPickStore: () => setPicking("pickup"),
        quote,
        quoting: false,
        quoteError: null,
        onRetryQuote: () => undefined,
      }}
      errand={errand}
      receipt={receipt}
      handoff={
        errand
          ? {
              code: (receipt?.goodsTotalCentavos ?? 0) >= PROTO_HANDOFF_MIN_GOODS_CENTAVOS ? PROTO_HANDOFF_CODE : null,
              arrivedAt,
            }
          : null
      }
      riders={riders}
      matching={matching}
      selectingId={selectingId}
      busy={busy}
      refreshing={refreshing}
      error={error}
      riderError={null}
      cancelling={false}
      onCancelErrand={() => setErrand((current) => (current ? { ...current, status: ErrandStatus.Cancelled } : current))}
      onCreate={onCreate}
      onRefreshStatus={onRefreshStatus}
      onOpenReceipt={() => setError(null)}
      onSelectRider={onSelectRider}
      onReloadRiders={findRiders}
      rating={{
        state: errand
          ? {
              errandId: errand.id,
              canRate: myStars == null,
              rateBy,
              myStars,
            }
          : null,
        onSubmit: (r) =>
          new Promise((resolve) =>
            later(600, () => {
              setMyStars(r.stars);
              resolve(null);
            }),
          ),
      }}
      suki={{
        state: errand
          ? { riderId: "demo-rider-1", shortName: "Juan D.", errandsTogether: 3, isSuki, canAdd: !isSuki }
          : null,
        onAdd: () =>
          new Promise((resolve) =>
            later(500, () => {
              setIsSuki(true);
              resolve(null);
            }),
          ),
        onManage: () => setError(null),
      }}
    />
    <PinPickerModal
      visible={picking != null}
      kind={picking ?? "dropoff"}
      title={picking === "pickup" ? "Pin the store" : "Pin your drop-off"}
      initial={picking === "pickup" ? storePin : dropoffPin}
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
