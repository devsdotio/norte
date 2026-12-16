import {
  ErrandStatus,
  RequestKind,
  centavosToPhp,
  formatPlace,
  isErrandOpen,
  defaultPaymentChoice,
  newCustomerGoodsLimit,
  phpToCentavos,
  quoteIsFresh,
  SettlementMode,
  type LatLng,
} from "@norte/shared";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking } from "react-native";

import { CustomerHomeView } from "@/features/customer/CustomerHomeView";
import { OnHoldScreen, isOnHoldError } from "@/features/customer/OnHold";
import type { StoreMode } from "@/features/customer/DeliverySection";
import { PinPickerModal } from "@/features/map/PinPickerModal";
import { parseCategoryParam } from "@/features/stores/category-link";
import { usePabiliList } from "@/features/stores/pabili-list";
import { useAuth } from "@/lib/auth-context";
import { confirmAction } from "@/lib/confirm";
import { useCustomerPlace } from "@/lib/customer-place-context";
import {
  fetchCustomerTrust,
  newCustomerCapHint,
  type CustomerTrust,
  type PabiliPaymentChoice,
} from "@/lib/customer-trust";
import { haptics } from "@/lib/haptics";
import { useLiveErrands } from "@/lib/use-live-errands";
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
  answerBudget,
  budgetDoorEstimateCentavos,
  budgetState,
  fetchBudgetRequests,
  type BudgetRequest,
} from "@/lib/budget-requests";
import {
  attachSellerProof,
  fetchDropoffProof,
  proofSignedUrl,
  type DropoffProof,
} from "@/lib/job-proofs";
import { pickSellerScreenshot } from "@/lib/customer-gallery";
import {
  cancelErrand,
  createPabiliErrand,
  createPadeliverErrand,
  fetchErrand,
  matchNearbyRiders,
  selectRider,
  type ErrandRow,
  type NearbyRider,
  type PabiliCategory,
} from "@/lib/errands";
import { fetchErrandRatingState, fetchRiderRatingSummaries, rateErrand, type ErrandRatingState } from "@/lib/ratings";
import { readRiderGps } from "@/lib/rider-location";
import { fetchMySukis, fetchSukiStates, setSuki, type Suki, type SukiState } from "@/lib/suki";
import { QUICK_ITEMS, addQuickItem, budgetPresetsPhp, guessCategory, hasQuickItem } from "@/lib/request-shortcuts";

/** Wait this long after a pin moves before asking for a new fee. */
const QUOTE_DEBOUNCE_MS = 400;

export default function PabiliRequestScreen() {
  const list = usePabiliList();
  // `errand`: open an existing errand (from Activity, or after creating one).
  // `suki`: book that suki rider directly (from Home's "Your suki" row, F9.5).
  // `category`: preselect a Pabili category (from Home's category circles in a live build).
  const params = useLocalSearchParams<{
    store?: string;
    errand?: string;
    kind?: string;
    suki?: string;
    category?: string;
  }>();
  // F3.1 — `kind=padeliver` opens the Padeliver form (from the Services tab).
  const padeliver = params.kind === RequestKind.Padeliver;
  const kind = padeliver ? RequestKind.Padeliver : RequestKind.Pabili;
  // Prefill from the store page's Pabili list, when there is one.
  const fromList = list.count > 0;
  const [description, setDescription] = useState(() => (fromList ? list.describe() : ""));
  // `category`: picked on Home.
  const linkedCategory = parseCategoryParam(params.category);
  const [category, setCategory] = useState<PabiliCategory>(() => linkedCategory ?? list.store?.category ?? "grocery");
  // The category follows what is typed until the customer picks one (here, on Home, or through a store's list).
  const categoryPicked = useRef(linkedCategory != null || (fromList && list.store?.category != null));
  useEffect(() => {
    if (categoryPicked.current) return;
    const guess = guessCategory(description);
    if (guess) setCategory(guess);
  }, [description]);
  const [budget, setBudget] = useState(() => (fromList ? String(list.approxTotalPhp) : ""));
  const { place } = useCustomerPlace();
  const savedDropoff = place ? formatPlace(place) : "";
  const [dropoff, setDropoff] = useState(savedDropoff);
  const [pickupHint, setPickupHint] = useState(() =>
    fromList ? (list.store?.name ?? "") : (params.store ?? ""),
  );

  // F3.3 — pins and the server's fee
  const [dropoffPin, setDropoffPin] = useState<LatLng | null>(place?.location ?? null);
  // Padeliver always needs a pickup pin.
  const [storeMode, setStoreMode] = useState<StoreMode>(padeliver ? "pin" : "any");
  // Padeliver seller-paid proof (F3.4), sent after the order is placed.
  const [sellerShot, setSellerShot] = useState<{ uri: string; mimeType: string } | null>(null);
  const [sellerNote, setSellerNote] = useState("");
  const [storePin, setStorePin] = useState<LatLng | null>(null);
  const [picking, setPicking] = useState<"dropoff" | "pickup" | null>(null);
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const quoteSeq = useRef(0);

  const [busy, setBusy] = useState(false);
  // Each error gets a fresh token, so the screen scrolls up to it even when the
  // same message is shown again.
  const [errorState, setErrorState] = useState<{ message: string; token: number } | null>(null);
  const error = errorState?.message ?? null;
  const setError = useCallback(
    (message: string | null) => setErrorState(message ? { message, token: Date.now() } : null),
    [],
  );
  // An error is about the form as it was when Create was tapped: once the
  // customer changes anything (types, pins, picks), it no longer applies.
  useEffect(() => {
    setErrorState(null);
  }, [description, budget, dropoff, category, pickupHint, dropoffPin, storeMode, storePin, sellerShot, sellerNote]);
  const [created, setCreated] = useState<ErrandRow | null>(null);
  const [riders, setRiders] = useState<NearbyRider[] | null>(null);
  const [matching, setMatching] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [riderError, setRiderError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [receipt, setReceipt] = useState<ErrandReceiptRow | null>(null);
  // F6.5 — the rider's pending request for a bigger budget.
  const [budgetRequest, setBudgetRequest] = useState<BudgetRequest | null>(null);
  const [budgetBusy, setBudgetBusy] = useState(false);
  const [dropoffProof, setDropoffProof] = useState<DropoffProof | null>(null);
  const [cancelling, setCancelling] = useState(false);
  // An errand opened by id that hasn't loaded yet: the form stays hidden until it has (or failed).
  const [openError, setOpenError] = useState<string | null>(null);
  const opening = params.errand != null && created?.id !== params.errand;
  // F7.3 — can this delivered errand still be rated, or what was given.
  const [ratingState, setRatingState] = useState<ErrandRatingState | null>(null);
  // F9.5 — the suki this request goes straight to, and the delivered errand's rider (make them your suki?).
  const [pinned, setPinned] = useState<Suki | null>(null);
  const [sukiState, setSukiState] = useState<SukiState | null>(null);
  // Kept apart from riderError, which a rider-list reload clears: "Juan can't take this one" stays above the list.
  const [sukiMiss, setSukiMiss] = useState<string | null>(null);
  // F5.2 — the rider gave the job back: the list reloads and says why.
  const [handedBack, setHandedBack] = useState<string | null>(null);
  const pinnedName = pinned ? pinned.shortName : null;
  useEffect(() => {
    if (!params.suki || params.errand) return;
    let live = true;
    void fetchMySukis().then((result) => {
      if (live) setPinned(result.sukis?.find((s) => s.riderId === params.suki) ?? null);
    });
    return () => {
      live = false;
    };
  }, [params.suki, params.errand]);

  // The saved place loads after the first render: use its pin if none is set yet.
  useEffect(() => {
    if (place?.location) setDropoffPin((current) => current ?? place.location);
  }, [place]);

  const storeReady = storeMode === "any" || storePin != null;
  // The budget prices the service fee into the quote (ADR-029); null until it's a real amount.
  const budgetCentavos = useMemo(() => {
    const php = Number.parseFloat(budget.replace(/,/g, ""));
    return Number.isFinite(php) && php > 0 ? phpToCentavos(php) : null;
  }, [budget]);

  // F1.2 — a new customer's cash-on-delivery limit. If it can't load, no hint;
  // create_errand_v2 still enforces the limit and its refusal is shown as written.
  const { session, profile, refreshProfile } = useAuth();
  // F1.2: read the hold status again when a new request opens (ops may have put the account on hold since sign-in).
  useEffect(() => {
    if (!params.errand) void refreshProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, []);
  const customerId = session?.user.id ?? null;
  const [trust, setTrust] = useState<CustomerTrust | null>(null);
  const loadTrust = useCallback(async () => {
    if (!customerId || padeliver) return;
    try {
      setTrust(await fetchCustomerTrust(customerId));
    } catch {
      setTrust(null);
    }
  }, [customerId, padeliver]);
  useEffect(() => {
    void loadTrust();
  }, [loadTrust]);
  const goodsLimit = trust ? newCustomerGoodsLimit(trust.deliveredCount, trust.settings) : null;

  // F2.4 (partial) — who pays the store. Re-suggested only when the budget crosses
  // the limit, so the customer's own choice survives further typing.
  const [paymentChoice, setPaymentChoice] = useState<PabiliPaymentChoice>(SettlementMode.RiderFrontsCod);
  const suggestedChoice = defaultPaymentChoice(budgetCentavos ?? 0, goodsLimit);
  useEffect(() => {
    setPaymentChoice(suggestedChoice);
  }, [suggestedChoice]);

  /** Ask the server for a fee; only the newest request's answer is kept. */
  const requestQuote = useCallback(async (): Promise<DeliveryQuote | null> => {
    if (!dropoffPin || !storeReady) return null;
    const seq = ++quoteSeq.current;
    setQuoting(true);
    setQuoteError(null);
    const result = await quoteDelivery({
      kind,
      dropoff: dropoffPin,
      pickup: storeMode === "pin" ? storePin : null,
      estimatedGoodsCentavos: padeliver ? null : budgetCentavos,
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
  }, [dropoffPin, storeMode, storePin, storeReady, budgetCentavos, kind, padeliver]);

  // A pin, the store choice or the budget changed: the old fee no longer applies.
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
        // Per-rider fees (rider_store_dropoff) are checked in quoteRiderFees instead.
        deliveryFeeCentavos: errand.fareBasis === "rider_store_dropoff" ? null : errand.deliveryFeeCentavos,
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
    // F7.3 averages (only riders with 5+ ratings come back) and F9.5 suki names; the list shows without
    // waiting for them, and its order (nearest first) never changes.
    const [summaries, mine] = await Promise.all([
      fetchRiderRatingSummaries(list.map((r) => r.riderId)),
      fetchMySukis(),
    ]);
    const sukiNames = new Map((mine.sukis ?? []).map((s) => [s.riderId, s.shortName]));
    if (summaries.size > 0 || sukiNames.size > 0) {
      setRiders((current) =>
        current?.map((r) => {
          const s = summaries.get(r.riderId);
          const sukiName = sukiNames.get(r.riderId);
          return {
            ...r,
            ...(s ? { ratingAverage: s.average, ratingCount: s.count } : {}),
            ...(sukiName ? { sukiName } : {}),
          };
        }) ?? current,
      );
    }
  }, []);

  // Reload riders when the errand or its status changes, not on every live reload.
  const createdRef = useRef(created);
  createdRef.current = created;
  const lastStatusRef = useRef<{ id: string; status: ErrandStatus } | null>(null);
  useEffect(() => {
    const errand = createdRef.current;
    const before = lastStatusRef.current;
    lastStatusRef.current = errand ? { id: errand.id, status: errand.status } : null;
    if (!errand || errand.status !== ErrandStatus.AwaitingRider) return;
    if (
      before?.id === errand.id &&
      (before.status === ErrandStatus.Confirmed || before.status === ErrandStatus.PickingUp)
    ) {
      setHandedBack("Your rider can't do this errand. Pick another one.");
    }
    void loadRiders(errand);
  }, [created?.id, created?.status, loadRiders]);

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
      setSukiMiss(null);
      setHandedBack(null);
    }
  }

  /** Re-read the errand. `quiet`: a live update or opening it, so no spinner. */
  const reloadErrand = useCallback(async (errandId: string, quiet: boolean) => {
    if (!quiet) {
      setRefreshing(true);
      setRiderError(null);
    }
    const result = await fetchErrand(errandId);
    if (!quiet) setRefreshing(false);
    if (result.error) {
      if (!quiet) setRiderError(result.error);
      return result.error;
    }
    if (!result.errand) return "We couldn't find that errand.";
    setCreated(result.errand);

    // F6.5: requests and answers touch the errand, so a live reload brings them.
    if (result.errand.kind === RequestKind.Pabili && result.errand.status === ErrandStatus.Purchasing) {
      const budgetResult = await fetchBudgetRequests(result.errand.id);
      if (!budgetResult.error) {
        const latest = budgetState(budgetResult.requests).latest;
        setBudgetRequest(latest?.status === "pending" ? latest : null);
      }
    } else {
      setBudgetRequest(null);
    }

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

    // ADR-031: the rider's drop-off photo, once delivered.
    if (result.errand.status === ErrandStatus.Delivered) {
      const proofResult = await fetchDropoffProof(result.errand.id);
      if (!proofResult.error) setDropoffProof(proofResult.proof ?? null);
    } else {
      setDropoffProof(null);
    }
    return null;
  }, []);

  // A delivered errand counts towards lifting the new-customer limit.
  const createdDelivered = created?.status === ErrandStatus.Delivered;
  useEffect(() => {
    if (createdDelivered) void loadTrust();
  }, [createdDelivered, loadTrust]);

  function onRefreshStatus() {
    if (created) void reloadErrand(created.id, false);
  }

  // Opened from Activity (or the app restarted on this screen): load that errand.
  // A failure is shown in place of the form, with Try again; a new load clears it when it lands.
  const [openAttempt, setOpenAttempt] = useState(0);
  useEffect(() => {
    if (!params.errand) return;
    let live = true;
    void reloadErrand(params.errand, true).then((error) => {
      if (live) setOpenError(error);
    });
    return () => {
      live = false;
    };
  }, [params.errand, openAttempt, reloadErrand]);

  // F7.3 — once delivered, ask the server whether it can still be rated (the window is its call).
  const deliveredId = created?.status === ErrandStatus.Delivered ? created.id : null;
  useEffect(() => {
    if (!deliveredId) return;
    let live = true;
    void fetchErrandRatingState(deliveredId).then((state) => {
      if (live) setRatingState(state);
    });
    return () => {
      live = false;
    };
  }, [deliveredId]);

  // F9.5 — the delivered errand's rider: their name, errands together, and whether they can be saved as suki.
  const deliveredRiderId = deliveredId ? (created?.riderId ?? null) : null;
  useEffect(() => {
    if (!deliveredRiderId) return;
    let live = true;
    void fetchSukiStates([deliveredRiderId]).then((states) => {
      if (live) setSukiState(states.get(deliveredRiderId) ?? null);
    });
    return () => {
      live = false;
    };
  }, [deliveredRiderId]);

  async function onAddSuki() {
    if (!deliveredRiderId) return "This rider can't be saved.";
    const result = await setSuki(deliveredRiderId, true);
    if (result.error) {
      haptics.error();
      void fetchSukiStates([deliveredRiderId]).then((states) => setSukiState(states.get(deliveredRiderId) ?? null));
      return result.error;
    }
    haptics.success();
    setSukiState((s) => (s ? { ...s, isSuki: true, canAdd: false } : s));
    return null;
  }

  /**
   * F9.5 — a request made for a suki goes straight to them through the normal pick (every rider check runs on
   * the server). If they can't take it now, the errand waits for a rider and the list shows, with the order kept.
   * Rider-based fares: each rider's fee is known only now, so the list shows the suki's fee to pick.
   */
  async function sendToPinned(errand: ErrandRow): Promise<ErrandRow> {
    if (!pinned || errand.fareBasis === "rider_store_dropoff") return errand;
    const picked = await selectRider(errand.id, pinned.riderId);
    if (picked.error || !picked.errand) {
      setSukiMiss(`${pinnedName ?? "Your suki"} can't take this errand right now. Pick another rider below.`);
      return errand;
    }
    return picked.errand;
  }

  function clearPinned() {
    setPinned(null);
    router.setParams({ suki: undefined });
  }

  async function onSubmitRating(rating: { stars: number; tags: string[]; comment: string | null }) {
    if (!deliveredId) return "This errand can't be rated.";
    const result = await rateErrand({ errandId: deliveredId, ...rating });
    if (result.error) {
      haptics.error();
      // Rated from another phone, or the window closed: show what the server says now.
      void fetchErrandRatingState(deliveredId).then((state) => state && setRatingState(state));
      return result.error;
    }
    haptics.success();
    setRatingState((s) => (s ? { ...s, canRate: false, myStars: result.stars ?? rating.stars } : s));
    return null;
  }

  // F5.6 — status changes arrive live while the errand is open on screen.
  const liveId = created && isErrandOpen(created.status) ? created.id : null;
  useLiveErrands(liveId ? { errandId: liveId } : null, () => {
    if (liveId) void reloadErrand(liveId, true);
  });

  async function onCancelErrand() {
    if (!created) return;
    const sure = await confirmAction({
      title: "Cancel this errand?",
      message:
        created.status === ErrandStatus.Confirmed
          ? "Your rider has accepted but hasn't started shopping. They'll see it's cancelled. You can't undo this."
          : "No rider will take it. You can't undo this.",
      confirmLabel: "Cancel errand",
      destructive: true,
    });
    if (!sure) return;
    setCancelling(true);
    setRiderError(null);
    const result = await cancelErrand(created);
    setCancelling(false);
    if (result.error) {
      haptics.error();
      setRiderError(result.error);
      // The status may have moved on (the rider started): show the latest.
      void reloadErrand(created.id, true);
      return;
    }
    haptics.success();
    if (result.errand) setCreated(result.errand);
    setRiders(null);
  }

  async function onOpenDropoffPhoto() {
    if (!dropoffProof) return;
    const result = await proofSignedUrl(dropoffProof.storagePath);
    if (result.error || !result.url) {
      setRiderError(result.error ?? "We couldn't open the photo. Please try again.");
      return;
    }
    await Linking.openURL(result.url);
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

  async function onPickSellerShot() {
    setError(null);
    const picked = await pickSellerScreenshot();
    if ("error" in picked) {
      setError(picked.error);
      return;
    }
    if ("cancelled" in picked) return;
    setSellerShot(picked);
  }

  /** F3.1 — Padeliver: pickup pin, what to pick up, drop-off; optional seller proof. */
  async function onCreatePadeliver() {
    const text = description.trim();
    const landmark = dropoff.trim();
    if (text.length < 3) {
      setError("Tell us what to pick up, at least 3 characters, e.g. \"1 small box\".");
      return;
    }
    if (!storePin) {
      setError("Pin the pickup on the map so we can work out the delivery fee.");
      return;
    }
    if (!dropoffPin) {
      setError("Pin your drop-off on the map so we can work out the delivery fee.");
      return;
    }
    if (!landmark) {
      setError("Add a drop-off landmark so your rider can find the exact door.");
      return;
    }

    setBusy(true);
    setError(null);
    const usable = quote && quoteIsFresh(quote.expiresAt) ? quote : await requestQuote();
    if (!usable) {
      setBusy(false);
      setError("The delivery fee isn't ready yet. Check the Delivery section and try again.");
      return;
    }
    const result = await createPadeliverErrand({
      quoteId: usable.id,
      description: text,
      dropoffLandmark: landmark,
      pickupHint: pickupHint.trim() || undefined,
    });
    if (result.error || !result.errand) {
      setBusy(false);
      setError(result.error ?? "Your request didn't go through. Please try again.");
      if (isOnHoldError(result.error)) void refreshProfile();
      setQuote(null);
      void requestQuote();
      return;
    }

    // The order is placed; the proof follows. A failed upload doesn't undo the order.
    if (sellerShot || sellerNote.trim()) {
      const proof = await attachSellerProof({ errandId: result.errand.id, screenshot: sellerShot, note: sellerNote });
      if (proof.error) {
        setRiderError(`Your request is placed, but the seller proof didn't save: ${proof.error}`);
      }
    }
    const placed = await sendToPinned(result.errand);
    setBusy(false);
    setCreated(placed);
    router.setParams({ errand: placed.id, suki: undefined });
    setPinned(null);
    setReceipt(null);
    setDropoffProof(null);
    setDescription("");
    setDropoff(savedDropoff);
    setPickupHint("");
    setStorePin(null);
    setSellerShot(null);
    setSellerNote("");
    setQuote(null);
  }

  async function onCreate() {
    if (padeliver) return onCreatePadeliver();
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

    // The customer's choice; the server re-checks it (new-customer limit, F1.2).
    // Pay-the-store has no seller-proof upload yet: that is Padeliver-only for now.
    const settlementMode = paymentChoice;

    setBusy(true);
    setError(null);
    // A quote lasts 10 minutes and works once: get a fresh one if needed.
    // It must also be priced for this budget (the service fee depends on it).
    const usable =
      quote && quoteIsFresh(quote.expiresAt) && quote.goodsCentavos === phpToCentavos(budgetPhp)
        ? quote
        : await requestQuote();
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
    if (result.error || !result.errand) {
      setBusy(false);
      setError(result.error ?? "Your request didn't go through. Please try again.");
      if (isOnHoldError(result.error)) void refreshProfile();
      // The quote may be spent or stale now; price again for the next try.
      setQuote(null);
      void requestQuote();
      return;
    }
    const placed = await sendToPinned(result.errand);
    setBusy(false);
    setCreated(placed);
    setPinned(null);
    // Keep the errand on screen if the app reloads; Activity links here the same way.
    router.setParams({ errand: placed.id, suki: undefined });
    list.clear();
    setReceipt(null);
    setDropoffProof(null);
    setDescription("");
    setBudget("");
    setDropoff(savedDropoff);
    setPickupHint("");
    setStorePin(null);
    setStoreMode("any");
    setQuote(null);
  }

  async function onAnswerBudget(approve: boolean) {
    if (!budgetRequest) return;
    setBudgetBusy(true);
    setRiderError(null);
    const result = await answerBudget(budgetRequest.id, approve);
    setBudgetBusy(false);
    if (result.error) {
      setRiderError(result.error);
      if (created) void reloadErrand(created.id, true);
      return;
    }
    setBudgetRequest(null);
  }

  // F1.2: on hold, a new request is refused by the server; say so before the form, not after it.
  if (profile?.onHold && !params.errand && !created) {
    return <OnHoldScreen onBack={() => router.back()} />;
  }

  return (
    <>
      <CustomerHomeView
        onBack={() => router.back()}
        padeliver={padeliver}
        sellerProof={{
          screenshotAdded: sellerShot != null,
          onPickScreenshot: () => void onPickSellerShot(),
          onRemoveScreenshot: () => setSellerShot(null),
          note: sellerNote,
          onNote: setSellerNote,
        }}
        payment={{
          choice: paymentChoice,
          onChoice: setPaymentChoice,
          capHint: trust && goodsLimit !== null ? newCustomerCapHint(trust.settings) : null,
        }}
        form={{
          description,
          onDescription: setDescription,
          category,
          onCategory: (v) => {
            categoryPicked.current = true;
            setCategory(v);
          },
          budget,
          onBudget: setBudget,
          quickItems: QUICK_ITEMS[kind].map((item) => ({ item, added: hasQuickItem(description, item) })),
          onQuickItem: (item) => setDescription((d) => addQuickItem(d, item)),
          budgetPresets: budgetPresetsPhp(goodsLimit == null ? null : centavosToPhp(goodsLimit)),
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
          padeliver,
        }}
        errand={created}
        receipt={receipt}
        riders={riders}
        matching={matching}
        selectingId={selectingId}
        busy={busy}
        refreshing={refreshing}
        error={error}
        errorToken={errorState?.token}
        riderError={riderError ?? (created?.status === ErrandStatus.AwaitingRider ? (handedBack ?? sukiMiss) : null)}
        budgetRequest={
          budgetRequest && created
            ? {
                request: budgetRequest,
                doorEstimateCentavos: budgetDoorEstimateCentavos(created, budgetRequest),
                busy: budgetBusy,
                onApprove: () => void onAnswerBudget(true),
                onKeep: () => void onAnswerBudget(false),
              }
            : null
        }
        onCreate={() => void onCreate()}
        onRefreshStatus={onRefreshStatus}
        cancelling={cancelling}
        onCancelErrand={() => void onCancelErrand()}
        onOpenReceipt={() => void onOpenReceipt()}
        onOpenDropoffPhoto={dropoffProof ? () => void onOpenDropoffPhoto() : undefined}
        onSelectRider={(id) => void onSelectRider(id)}
        onReloadRiders={() => created && void loadRiders(created)}
        opening={
          opening && params.errand
            ? {
                error: openError,
                onRetry: () => {
                  setOpenError(null);
                  setOpenAttempt((n) => n + 1);
                },
              }
            : null
        }
        // A state left over from another errand is never shown.
        rating={{ state: ratingState?.errandId === deliveredId ? ratingState : null, onSubmit: onSubmitRating }}
        suki={{
          state: sukiState?.riderId === deliveredRiderId ? sukiState : null,
          onAdd: onAddSuki,
          onManage: () => router.push("/sukis" as Href),
        }}
        pinnedSuki={pinned && pinnedName ? { name: pinnedName, onClear: clearPinned } : null}
      />
      <PinPickerModal
        visible={picking != null}
        kind={picking ?? "dropoff"}
        title={picking === "pickup" ? (padeliver ? "Pin the pickup" : "Pin the store") : "Pin your drop-off"}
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
