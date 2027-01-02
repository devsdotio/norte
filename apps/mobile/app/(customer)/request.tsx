import {
  ErrandStatus,
  PHASE1_BOGO,
  RequestKind,
  canAddItemPhoto,
  checkStoreInput,
  errandCategoryForStore,
  pinMatchesStore,
  centavosToPhp,
  itemPhotoPath,
  problemPhotoPath,
  orderDescription,
  formatPlace,
  haversineMeters,
  isErrandOpen,
  nextPaymentChoice,
  newCustomerGoodsLimit,
  phpToCentavos,
  quoteIsFresh,
  SettlementMode,
  type LatLng,
  type ProblemReportInput,
  type RecentOrder,
} from "@norte/shared";
import * as Crypto from "expo-crypto";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Linking } from "react-native";

import { CATEGORIES } from "@/features/customer/catalog";
import { findIdea } from "@/features/customer/home-ideas";
import { riderLostMessage } from "@/features/customer/rider-lost";
import { CustomerHomeView } from "@/features/customer/CustomerHomeView";
import type { DraftItemPhoto, DropoffSource } from "@/features/customer/order/OrderSteps";
import {
  REVIEW_STEP,
  firstIncompleteStep,
  orderStepField,
  orderStepIssue,
  stepAfter,
  stepBefore,
  type OrderDraft,
  type OrderField,
  type OrderStep,
  placeNeedsReview,
} from "@/features/customer/order/order-steps";
import { loadRecentOrders, saveRecentOrder } from "@/lib/recent-orders";
import { useInterruptedCapture, withCapture } from "@/lib/capture-recovery";
import { readRiderGps } from "@/lib/rider-location";
import { OnHoldScreen, isOnHoldError } from "@/features/customer/OnHold";
import type { StoreMode } from "@/features/customer/DeliverySection";
import { PinPickerModal } from "@/features/map/PinPickerModal";
import { parseCategoryParam } from "@/features/stores/category-link";
import { useStoreDirectory } from "@/features/stores/use-store-directory";
import { addStore, fetchStore, setErrandStore, type DirectoryStore } from "@/lib/stores";
import { useAuth } from "@/lib/auth-context";
import { confirmAction } from "@/lib/confirm";
import { useCustomerPlace } from "@/lib/customer-place-context";
import {
  fetchCustomerTrust,
  newCustomerCapHint,
  newCustomerOverCapHint,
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
import { pickItemPhoto, pickSellerScreenshot } from "@/lib/customer-gallery";
import { attachItemPhotos, deleteItemPhoto, uploadItemPhoto } from "@/lib/item-photos";
import { useNow } from "@/lib/use-now";
import {
  cancelErrand,
  createPabiliErrand,
  createPadeliverErrand,
  fetchErrand,
  fetchFastestOfferState,
  matchRidersForErrand,
  requestFastestRider,
  selectRider,
  type ErrandRow,
  type NearbyRider,
  type PabiliCategory,
} from "@/lib/errands";
import { fetchErrandRatingState, fetchRiderRatingSummaries, rateErrand, type ErrandRatingState } from "@/lib/ratings";
import { fetchCancelReason } from "@/lib/cancel-reason";
import { fetchProblemReportState, reportProblem, uploadProblemPhoto, type ProblemReportState } from "@/lib/problem-reports";
import type { ProblemPhotoDraft } from "@/features/customer/ProblemReportCard";
import { fetchMySukis, fetchSukiStates, setSuki, type Suki, type SukiState } from "@/lib/suki";
import { QUICK_ITEMS, addQuickItem, budgetPresetsPhp, guessCategory, hasQuickItem } from "@/lib/request-shortcuts";
import { goBack } from "@/lib/go-back";
import { fetchArrival, fetchHandoffCode, fetchHandoffCodeNeeded } from "@/lib/handoff";
import { errandVoucherDiscount, fetchErrandVoucher, type ErrandVoucherRow } from "@/lib/vouchers";

/** Wait this long after a pin moves before asking for a new fee. */
const QUOTE_DEBOUNCE_MS = 400;
const FEE_CHANGED = "The delivery fee changed. Check the new total, then tap Place again.";

export default function PabiliRequestScreen() {
  // `errand`: open an existing errand (from Activity, or after creating one).
  // `suki`: book that suki rider directly (from Home's "Your suki" row, F9.5).
  // `category`: preselect a Pabili category (from Home's category circles in a live build).
  const params = useLocalSearchParams<{
    store?: string;
    /** F2.7 — a store from Home's directory: picked on the store step. */
    storeId?: string;
    errand?: string;
    kind?: string;
    suki?: string;
    category?: string;
    /** A ready-made list from Home (`home-ideas.ts`): fills in the items and category. */
    idea?: string;
    /** "Order again" from Activity: prefill from that errand and open the review. */
    again?: string;
  }>();
  // F3.1 — `kind=padeliver` opens the Padeliver form (from the Services tab).
  const padeliver = params.kind === RequestKind.Padeliver;
  const kind = padeliver ? RequestKind.Padeliver : RequestKind.Pabili;
  const idea = padeliver ? null : findIdea(params.idea);
  const [description, setDescription] = useState(() => idea?.items.join("\n") ?? "");
  // `category`: picked on Home, or the idea's.
  const linkedCategory = parseCategoryParam(params.category) ?? idea?.category ?? null;
  const [category, setCategory] = useState<PabiliCategory>(() => linkedCategory ?? "grocery");
  // The category follows what is typed until the customer picks one (here, on Home, or by picking a store).
  const categoryPicked = useRef(linkedCategory != null);
  useEffect(() => {
    if (categoryPicked.current) return;
    const guess = guessCategory(description);
    if (guess) setCategory(guess);
  }, [description]);
  const [budget, setBudget] = useState("");
  // F2.1 — photos of what to buy, uploaded in the background from step 1 and attached once the errand exists.
  const [photos, setPhotos] = useState<DraftItemPhoto[]>([]);
  const { place } = useCustomerPlace();
  const savedDropoff = place ? formatPlace(place) : "";
  const [dropoff, setDropoff] = useState(savedDropoff);
  const [pickupHint, setPickupHint] = useState(() => params.store ?? "");

  // F3.3 — pins and the server's fee
  const [dropoffPin, setDropoffPin] = useState<LatLng | null>(place?.location ?? null);
  // Padeliver always needs a pickup pin.
  const [storeMode, setStoreMode] = useState<StoreMode>(padeliver ? "pin" : "any");
  // Padeliver seller-paid proof (F3.4), sent after the order is placed.
  const [sellerShot, setSellerShot] = useState<{ uri: string; mimeType: string } | null>(null);
  const [sellerNote, setSellerNote] = useState("");
  const [storePin, setStorePin] = useState<LatLng | null>(null);
  // F2.7 — a store picked from the directory (its pin and name fill the store step), or `storeOwn`: pinned by hand.
  const directory = useStoreDirectory();
  const [pickedStore, setPickedStore] = useState<DirectoryStore | null>(null);
  const [storeOwn, setStoreOwn] = useState(false);
  const pickStore = useCallback((store: DirectoryStore) => {
    setPickedStore(store);
    setStoreOwn(false);
    setStoreMode("pin");
    setStorePin(store.location);
    setPickupHint(store.name);
    if (!categoryPicked.current) {
      categoryPicked.current = true;
      setCategory(errandCategoryForStore(store.category));
    }
  }, []);
  const clearStore = useCallback(() => {
    setPickedStore(null);
    setStorePin(null);
    setPickupHint("");
  }, []);
  // Opened from a store on Home: pick it once it loads (a missing or hidden store just leaves the step empty).
  useEffect(() => {
    const id = params.storeId;
    if (!id) return;
    let live = true;
    void fetchStore(id).then((result) => {
      if (live && result.store) pickStore(result.store);
    });
    return () => {
      live = false;
    };
  }, [params.storeId, pickStore]);
  const [picking, setPicking] = useState<"dropoff" | "saved" | "pickup" | null>(null);
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const quoteSeq = useRef(0);

  const [busy, setBusy] = useState(false);
  // Each error gets a fresh token, so the screen scrolls up to it even when the
  // same message is shown again.
  const [errorState, setErrorState] = useState<{ message: string; token: number; field: OrderField | null } | null>(null);
  const error = errorState?.message ?? null;
  const setError = useCallback(
    (message: string | null, field: OrderField | null = null) =>
      setErrorState(message ? { message, token: Date.now(), field } : null),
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
  const [errandVoucher, setErrandVoucher] = useState<ErrandVoucherRow | null>(null);
  // ADR-050/051: the customer's handoff code (read once per errand) and the rider's "I'm here".
  const [handoff, setHandoff] = useState<{ errandId: string; code: string | null; arrivedAt: string | null } | null>(null);
  // Read by reloadErrand (a stable callback), so the code is fetched once per errand, not on every live update.
  const handoffRef = useRef(handoff);
  useEffect(() => {
    handoffRef.current = handoff;
  }, [handoff]);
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
  const [problemState, setProblemState] = useState<ProblemReportState | null>(null);
  const [cancelReason, setCancelReason] = useState<{ errandId: string; text: string | null } | null>(null);
  // F9.5 — the suki this request goes straight to, and the delivered errand's rider (make them your suki?).
  const [pinned, setPinned] = useState<Suki | null>(null);
  const [sukiState, setSukiState] = useState<SukiState | null>(null);
  // Kept apart from riderError, which a rider-list reload clears: "Juan can't take this one" stays above the list.
  const [sukiMiss, setSukiMiss] = useState<string | null>(null);
  // The order went through but a photo or the seller proof didn't. Kept apart from both errors, which clear themselves.
  const [placedNotice, setPlacedNotice] = useState<string | null>(null);
  // F5.2 — the rider gave the job back: the list reloads and says why.
  const [handedBack, setHandedBack] = useState<string | null>(null);
  // F2.8 — Fastest rider offers for this errand: idle, running (with the close time) or fallen back to the list.
  const [fastest, setFastest] = useState<{
    status: "idle" | "offers_open" | "fallback";
    expiresAt: string | null;
    round: number | null;
  }>({ status: "idle", expiresAt: null, round: null });
  const [fastestBusy, setFastestBusy] = useState(false);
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

  // Pabili order stepper (spec 2026-12-19-pabili-flow-v3, §1). Padeliver keeps the one-page form.
  const [step, setStep] = useState<OrderStep>(0);
  // After an Edit from the review, Continue goes straight back to it.
  const [returnToReview, setReturnToReview] = useState(false);
  const [dropoffSource, setDropoffSource] = useState<DropoffSource | null>(place?.location ? "saved" : null);
  const [locating, setLocating] = useState(false);
  const [recent, setRecent] = useState<RecentOrder[]>([]);

  // The saved place loads after the first render: use its pin if none is set yet.
  useEffect(() => {
    if (!place?.location || dropoffPin) return;
    setDropoffPin(place.location);
    setDropoffSource("saved");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the place arrives, never over a chosen pin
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

  // Recent orders on this phone (not for Padeliver).
  useEffect(() => {
    if (!customerId || padeliver) return;
    let live = true;
    void loadRecentOrders(customerId).then((list) => {
      if (live) setRecent(list);
    });
    return () => {
      live = false;
    };
  }, [customerId, padeliver]);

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

  // F2.4 (partial) — who pays the store. Re-suggested only when the budget crosses the limit; a late or
  // failed read of the customer's record never resets their own pick (`nextPaymentChoice`).
  const [paymentChoice, setPaymentChoice] = useState<PabiliPaymentChoice>(SettlementMode.RiderFrontsCod);
  const [choiceTouched, setChoiceTouched] = useState(false);
  // null while the record isn't loaded; an experienced customer (no limit) is never over.
  const overLimit = trust == null ? null : goodsLimit != null && (budgetCentavos ?? 0) > goodsLimit;
  const [seenOverLimit, setSeenOverLimit] = useState<boolean | null>(null);
  if (overLimit !== seenOverLimit) {
    setSeenOverLimit(overLimit);
    setPaymentChoice((current) =>
      nextPaymentChoice({ current, touched: choiceTouched, prevOver: seenOverLimit, over: overLimit }),
    );
  }

  // ── Order stepper ──────────────────────────────────────────────────────────
  const draft: OrderDraft = {
    description,
    budget,
    dropoffPin,
    dropoffLandmark: dropoff,
    storeMode,
    storePin,
    paysStore: paymentChoice === SettlementMode.CustomerPaidSeller,
    photoCount: photos.length,
    photosPending: photos.some((ph) => ph.status === "uploading")
      ? "uploading"
      : photos.some((ph) => ph.status === "failed")
        ? "failed"
        : null,
  };

  // ── Item photos (F2.1) ─────────────────────────────────────────────────────
  function setPhotoStatus(id: string, status: DraftItemPhoto["status"]) {
    setPhotos((list) => list.map((ph) => (ph.id === id ? { ...ph, status } : ph)));
  }

  async function uploadPhoto(id: string, uri: string) {
    if (!customerId) return;
    setPhotoStatus(id, "uploading");
    const result = await uploadItemPhoto(itemPhotoPath(customerId, id), { uri, mimeType: "image/jpeg" });
    setPhotoStatus(id, result.error ? "failed" : "done");
  }

  // Android can close the app behind the camera or gallery: this is what the form needs to come back as it was.
  const formDraft = {
    description, category, categoryPicked: categoryPicked.current, budget, photos, dropoff, dropoffPin, dropoffSource,
    storeMode, storePin, pickedStore, storeOwn, pickupHint, sellerShot, sellerNote, step, returnToReview,
    paymentChoice, choiceTouched,
  };
  const formCapture = () => ({
    key: `order:${kind}`,
    route: `/(customer)/request?kind=${kind}${params.suki ? `&suki=${params.suki}` : ""}`,
    draft: formDraft,
  });
  useInterruptedCapture(params.errand || !customerId ? null : `order:${kind}`, ({ draft: saved, photo }) => {
    const d = saved as typeof formDraft;
    categoryPicked.current = d.categoryPicked;
    setDescription(d.description);
    setCategory(d.category);
    setBudget(d.budget);
    setDropoff(d.dropoff);
    setDropoffPin(d.dropoffPin);
    setDropoffSource(d.dropoffSource);
    setStoreMode(d.storeMode);
    setStorePin(d.storePin);
    setPickedStore(d.pickedStore);
    setStoreOwn(d.storeOwn);
    setPickupHint(d.pickupHint);
    setSellerNote(d.sellerNote);
    setSellerShot(padeliver && photo ? photo : d.sellerShot);
    setStep(d.step);
    setReturnToReview(d.returnToReview);
    setPaymentChoice(d.paymentChoice);
    setChoiceTouched(d.choiceTouched);
    setPhotos(d.photos);
    // Uploads that were still running stopped with the app.
    for (const ph of d.photos) if (ph.status !== "done") void uploadPhoto(ph.id, ph.uri);
    if (!padeliver && photo) addPhoto(photo.uri);
  });

  function addPhoto(uri: string) {
    const id = Crypto.randomUUID();
    setPhotos((list) => (canAddItemPhoto(list.length) ? [...list, { id, uri, status: "uploading" }] : list));
    void uploadPhoto(id, uri);
  }

  async function onAddPhoto(source: "camera" | "library") {
    if (!canAddItemPhoto(photos.length)) return;
    const picked = await withCapture(formCapture(), () => pickItemPhoto(source));
    if ("cancelled" in picked) return;
    if ("error" in picked) {
      haptics.error();
      setError(picked.error);
      return;
    }
    haptics.tap();
    setError(null);
    addPhoto(picked.uri);
  }

  function onRemovePhoto(id: string) {
    haptics.tap();
    const photo = photos.find((ph) => ph.id === id);
    setPhotos((list) => list.filter((ph) => ph.id !== id));
    // Tidy up the upload; nothing unattached ever reaches a rider anyway.
    if (photo?.status === "done" && customerId) void deleteItemPhoto(itemPhotoPath(customerId, id));
  }

  function onRetryPhoto(id: string) {
    const photo = photos.find((ph) => ph.id === id);
    if (photo) void uploadPhoto(id, photo.uri);
  }

  function onContinue() {
    const issue = orderStepIssue(step, draft);
    if (issue) {
      haptics.error();
      setError(issue.message, orderStepField(step, draft));
      return;
    }
    haptics.tap();
    setError(null);
    // An edit can open another question (a bigger budget now needs a store): answer it before the review.
    const next = stepAfter(step, returnToReview);
    const target = next === REVIEW_STEP ? firstIncompleteStep(draft) : next;
    setStep(target);
    setReturnToReview(next === REVIEW_STEP && target !== REVIEW_STEP);
  }

  function onStepBack() {
    const back = stepBefore(step);
    if (back == null) return;
    setError(null);
    setReturnToReview(false);
    setStep(back);
  }

  function onEditStep(target: OrderStep) {
    setError(null);
    setReturnToReview(true);
    setStep(target);
  }

  function onRecentOrder(order: RecentOrder) {
    haptics.tap();
    setDescription(order.description);
    setBudget(String(order.budgetPhp));
    const known = CATEGORIES.find((c) => c.value === order.category);
    if (known) {
      categoryPicked.current = true;
      setCategory(known.value);
    }
  }

  function onSavedDropoff() {
    if (!place) return;
    setDropoff(savedDropoff);
    if (!place.location) {
      setPicking("saved");
      return;
    }
    setDropoffPin(place.location);
    setDropoffSource("saved");
  }

  async function onHereDropoff() {
    setError(null);
    setLocating(true);
    const fix = await readRiderGps();
    setLocating(false);
    if (!fix.coords) {
      haptics.error();
      setError(
        fix.denied
          ? "Norte can't see your location. Allow it in your phone's settings, or choose on the map."
          : (fix.error ?? "We couldn't find your location. Try again, or choose on the map."),
      );
      return;
    }
    haptics.tap();
    setDropoffPin({ lat: fix.coords.lat, lng: fix.coords.lng });
    setDropoffSource("here");
    // The saved place's landmark describes where the customer is now only when they are there.
    const atSaved =
      place?.location != null &&
      haversineMeters(place.location, { lat: fix.coords.lat, lng: fix.coords.lng }) <= PHASE1_BOGO.shortTripMeters;
    if (dropoff === savedDropoff && !atSaved) setDropoff("");
  }

  /** "Order again": the same items, budget, drop-off, store and payment; the fee is quoted again. */
  function prefillFrom(errand: ErrandRow) {
    if (errand.kind !== RequestKind.Pabili) return;
    const text = errand.description ?? "";
    categoryPicked.current = false;
    setDescription(text);
    setBudget(String(centavosToPhp(errand.estimatedGoodsCentavos)));
    setDropoff(errand.dropoffLandmark);
    const savedPin = place?.location ?? null;
    if (errand.dropoffPoint) {
      setDropoffPin(errand.dropoffPoint);
      const atSaved =
        savedPin != null && savedPin.lat === errand.dropoffPoint.lat && savedPin.lng === errand.dropoffPoint.lng;
      setDropoffSource(atSaved ? "saved" : "map");
    }
    setStoreMode(errand.pickupPoint ? "pin" : "any");
    setStorePin(errand.pickupPoint);
    // Order again: the old pin and name, as if pinned by hand.
    setPickedStore(null);
    setStoreOwn(errand.pickupPoint != null);
    setPickupHint(errand.pickupHint ?? "");
    if (
      errand.settlementMode === SettlementMode.RiderFrontsCod ||
      errand.settlementMode === SettlementMode.CustomerPaidSeller
    ) {
      setChoiceTouched(true);
      setPaymentChoice(errand.settlementMode);
    }
    setReturnToReview(false);
    setStep(
      firstIncompleteStep({
        description: text,
        budget: String(centavosToPhp(errand.estimatedGoodsCentavos)),
        dropoffPin: errand.dropoffPoint,
        dropoffLandmark: errand.dropoffLandmark,
        storeMode: errand.pickupPoint ? "pin" : "any",
        storePin: errand.pickupPoint,
        paysStore: errand.settlementMode === SettlementMode.CustomerPaidSeller,
      }),
    );
  }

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

  const createdRef = useRef(created);
  createdRef.current = created;

  const loadRiders = useCallback(async (errand: ErrandRow) => {
    setMatching(true);
    setRiderError(null);
    setRiders(null);

    // Riders near the errand's store (or drop-off), chosen by the server from the errand itself.
    const [result, fees] = await Promise.all([
      matchRidersForErrand(errand),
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
    // F2.8: pick up an offer run that is already going (a reload, or opening the errand again).
    void fetchFastestOfferState(errand.id).then((state) => {
      if (state.error || !state.data || createdRef.current?.id !== errand.id) return;
      if (state.data.status === "offers_open") {
        setFastest({ status: "offers_open", expiresAt: state.data.expiresAt, round: state.data.round });
      } else if (state.data.status === "fallback") {
        setFastest({ status: "fallback", expiresAt: null, round: state.data.round });
      } else if (state.data.status === "none") {
        setFastest({ status: "idle", expiresAt: null, round: null });
      }
    });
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
  const lastStatusRef = useRef<{ id: string; status: ErrandStatus } | null>(null);
  useEffect(() => {
    const errand = createdRef.current;
    const before = lastStatusRef.current;
    lastStatusRef.current = errand ? { id: errand.id, status: errand.status } : null;
    if (!errand || errand.status !== ErrandStatus.AwaitingRider) return;
    const lost = before?.id === errand.id ? riderLostMessage(before.status) : null;
    if (lost) setHandedBack(lost);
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
      setFastest({ status: "idle", expiresAt: null, round: null });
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

    // F9.1: the voucher on this errand, so the amount at the door matches what the rider collects. A failed read keeps the last one.
    const voucher = await fetchErrandVoucher(result.errand.id);
    if (voucher !== undefined) setErrandVoucher(voucher);

    // ADR-050/051: on the way to the door, the rider's "I'm here", and the code if it is a high-value order.
    if (result.errand.status !== ErrandStatus.InTransit) {
      setHandoff(null);
    } else {
      const id = result.errand.id;
      const arrivedAt = await fetchArrival(id);
      const known = handoffRef.current?.errandId === id ? handoffRef.current.code : null;
      const code = known ?? ((await fetchHandoffCodeNeeded(id)) ? await fetchHandoffCode(id) : null);
      setHandoff({ errandId: id, code, arrivedAt });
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

  // F2.8 — while offers run, poll the server state: it widens once at 45 s, then falls back to the list.
  const fastestOfferErrandId =
    created && created.status === ErrandStatus.AwaitingRider && fastest.status === "offers_open" ? created.id : null;
  useEffect(() => {
    if (!fastestOfferErrandId) return;
    let live = true;
    // One request at a time, and none while the app is in the background (audit 2026-12-21): a slow answer
    // no longer stacks a second call, and a backgrounded phone stops polling until it is opened again.
    let inFlight = false;
    const poll = async () => {
      if (inFlight || AppState.currentState !== "active") return;
      inFlight = true;
      const state = await fetchFastestOfferState(fastestOfferErrandId).finally(() => {
        inFlight = false;
      });
      if (!live || state.error || !state.data) return;
      if (state.data.status === "offers_open") {
        setFastest({ status: "offers_open", expiresAt: state.data.expiresAt, round: state.data.round });
      } else if (state.data.status === "fallback") {
        setFastest({ status: "fallback", expiresAt: null, round: state.data.round });
      } else if (state.data.status === "assigned") {
        setFastest({ status: "idle", expiresAt: null, round: null });
        void reloadErrand(fastestOfferErrandId, true);
      }
    };
    const timer = setInterval(() => void poll(), 3000);
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") void poll();
    });
    return () => {
      live = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [fastestOfferErrandId, reloadErrand]);

  const fastestNow = useNow(fastestOfferErrandId != null);
  const fastestSecondsLeft =
    fastest.expiresAt != null ? Math.max(0, Math.ceil((Date.parse(fastest.expiresAt) - fastestNow) / 1000)) : null;

  async function onRequestFastest() {
    if (!created) return;
    setFastestBusy(true);
    setRiderError(null);
    const result = await requestFastestRider(created.id);
    setFastestBusy(false);
    if (result.error) {
      haptics.error();
      setRiderError(result.error);
      return;
    }
    if ((result.offerCount ?? 0) > 0) {
      setFastest({ status: "offers_open", expiresAt: result.expiresAt ?? null, round: result.round ?? 1 });
    } else {
      setFastest({ status: "fallback", expiresAt: null, round: result.round ?? null });
    }
  }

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

  // "Order again" from Activity: read that errand and open the review, prefilled. Once only.
  useEffect(() => {
    if (!params.again || params.errand || padeliver) return;
    const againId = params.again;
    let live = true;
    void fetchErrand(againId).then((result) => {
      if (!live) return;
      router.setParams({ again: undefined });
      if (result.errand) prefillFrom(result.errand);
      else setError(result.error ?? "We couldn't load that order. Fill it in below.");
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per `again`; prefillFrom reads the latest place
  }, [params.again, params.errand, padeliver]);

  /** "Order again" under a delivered or cancelled errand on this screen: a fresh order, prefilled. */
  function onOrderAgain() {
    if (!created) return;
    const from = created;
    router.setParams({ errand: undefined });
    setCreated(null);
    setRiders(null);
    setReceipt(null);
    setErrandVoucher(null);
    setDropoffProof(null);
    setRatingState(null);
    setProblemState(null);
    setSukiState(null);
    setFastest({ status: "idle", expiresAt: null, round: null });
    prefillFrom(from);
  }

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

  // F7.4 — once cancelled: the reason ops gave, or the no-rider timeout.
  const cancelledId = created?.status === ErrandStatus.Cancelled ? created.id : null;
  useEffect(() => {
    if (!cancelledId) return;
    let live = true;
    void fetchCancelReason(cancelledId, customerId).then((text) => {
      if (live) setCancelReason({ errandId: cancelledId, text });
    });
    return () => {
      live = false;
    };
  }, [cancelledId, customerId]);

  // F7.4 — once delivered: the customer's problem report, or whether one can still be sent (the server checks again).
  useEffect(() => {
    if (!deliveredId) return;
    let live = true;
    void fetchProblemReportState(deliveredId, ErrandStatus.Delivered).then((state) => {
      if (live) setProblemState(state);
    });
    return () => {
      live = false;
    };
  }, [deliveredId]);

  async function onSubmitProblem(input: ProblemReportInput & { photos: ProblemPhotoDraft[] }) {
    if (!deliveredId || !customerId) return "This errand can't be reported.";
    const paths: string[] = [];
    for (const photo of input.photos) {
      const uploaded = await uploadProblemPhoto(problemPhotoPath(customerId, photo.id), { uri: photo.uri, mimeType: "image/jpeg" });
      if (uploaded.error || !uploaded.path) {
        haptics.error();
        return uploaded.error ?? "A photo didn't upload. Please add it again.";
      }
      paths.push(uploaded.path);
    }
    const result = await reportProblem({
      errandId: deliveredId,
      kind: input.kind,
      note: input.note,
      claimedCentavos: input.amountCentavos,
      photoPaths: paths,
    });
    if (result.error || !result.report) {
      haptics.error();
      // Sent from another phone, or the window closed: show what the server says now.
      void fetchProblemReportState(deliveredId, ErrandStatus.Delivered).then((state) => state && setProblemState(state));
      return result.error ?? "We couldn't send your report. Try again.";
    }
    haptics.success();
    const report = result.report;
    setProblemState((s) => (s ? { ...s, report, canReport: false } : s));
    return null;
  }

  // ADR-045 — who is on the way: the rider's short name, given by the server only once they accepted.
  const activeRiderId =
    created && isErrandOpen(created.status) && created.status !== ErrandStatus.AwaitingRider && created.status !== ErrandStatus.AwaitingConfirm
      ? (created.riderId ?? null)
      : null;
  const [activeRider, setActiveRider] = useState<{ riderId: string; name: string } | null>(null);
  useEffect(() => {
    if (!activeRiderId) return;
    let live = true;
    void fetchSukiStates([activeRiderId]).then((states) => {
      const name = states.get(activeRiderId)?.shortName;
      if (live && name) setActiveRider({ riderId: activeRiderId, name });
    });
    return () => {
      live = false;
    };
  }, [activeRiderId]);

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
    const picked = await withCapture(formCapture(), pickSellerScreenshot);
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
      setError("Add a drop-off landmark so your rider can find the exact door.", "landmark");
      return;
    }

    setBusy(true);
    setError(null);
    const shown = quote && quoteIsFresh(quote.expiresAt) ? quote : null;
    const usable = shown ?? (await requestQuote());
    if (!usable) {
      setBusy(false);
      setError("The delivery fee isn't ready yet. Check the Delivery section and try again.");
      return;
    }
    if (usable !== shown && placeNeedsReview(quote, usable)) {
      setBusy(false);
      setError(FEE_CHANGED);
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
    setFastest({ status: "idle", expiresAt: null, round: null });
    setPlacedNotice(null);

    // The order is placed; the proof follows. A failed upload doesn't undo the order.
    if (sellerShot || sellerNote.trim()) {
      const proof = await attachSellerProof({ errandId: result.errand.id, screenshot: sellerShot, note: sellerNote });
      if (proof.error) {
        setPlacedNotice(`Your request is placed, but the seller proof didn't save: ${proof.error}`);
      }
    }
    const placed = await sendToPinned(result.errand);
    setBusy(false);
    setCreated(placed);
    router.setParams({ errand: placed.id, suki: undefined });
    setPinned(null);
    setReceipt(null);
    setErrandVoucher(null);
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
    // A photo-only order gets a short description ("Items in the photo"), so the server's rules stay as they are.
    const text = orderDescription(description, photos.length);
    const landmark = dropoff.trim();
    const budgetPhp = Number.parseFloat(budget.replace(/,/g, ""));

    // Stepper: anything missing sends the customer to that step, with the reason (and Continue comes back here).
    const missing = orderStepIssue(REVIEW_STEP, draft);
    if (missing) {
      haptics.error();
      setReturnToReview(true);
      setStep(missing.step);
      setError(missing.message, orderStepField(missing.step, draft));
      return;
    }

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
      setError("Add a drop-off landmark so your rider can find the exact door.", "landmark");
      return;
    }

    // The customer's choice; the server re-checks it (new-customer limit, F1.2).
    // Pay-the-store has no seller-proof upload yet: that is Padeliver-only for now.
    const settlementMode = paymentChoice;

    setBusy(true);
    setError(null);
    // A quote lasts 10 minutes and works once: get a fresh one if needed.
    // It must also be priced for this budget (the service fee depends on it).
    const shown =
      quote && quoteIsFresh(quote.expiresAt) && quote.goodsCentavos === phpToCentavos(budgetPhp) ? quote : null;
    const usable = shown ?? (await requestQuote());
    if (!usable) {
      setBusy(false);
      setError("The delivery fee isn't ready yet. Check the Delivery section and try again.");
      return;
    }
    if (usable !== shown && placeNeedsReview(quote, usable)) {
      setBusy(false);
      setError(FEE_CHANGED);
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
    // F2.1 — the photos go with the order. One retry; a miss never undoes the order, it only tells the customer.
    const photoPaths = customerId ? photos.map((ph) => itemPhotoPath(customerId, ph.id)) : [];
    let photoMiss: string | null = null;
    if (photoPaths.length > 0) {
      let attached = await attachItemPhotos(result.errand.id, photoPaths);
      if (attached.error) attached = await attachItemPhotos(result.errand.id, photoPaths);
      if (attached.error) {
        photoMiss = "Your order is placed, but the photos didn't attach. Describe the items to your rider in chat.";
      }
    }
    // Remembered on this phone for "Order again" chips (text only, never the photos); never blocks the order.
    if (customerId) {
      void saveRecentOrder(customerId, {
        description: text,
        budgetPhp,
        category,
        orderedAt: new Date().toISOString(),
      }).then(setRecent);
    }
    // F2.7 — before any rider is asked (the server takes a store only until then). Never blocks the order.
    await linkStore(result.errand.id);
    const placed = await sendToPinned(result.errand);
    setBusy(false);
    setFastest({ status: "idle", expiresAt: null, round: null });
    setCreated(placed);
    setPinned(null);
    // Keep the errand on screen if the app reloads; Activity links here the same way.
    router.setParams({ errand: placed.id, suki: undefined, storeId: undefined });
    // The next order starts again at step 1, from the saved place.
    setPhotos([]);
    setPlacedNotice(photoMiss);
    setStep(0);
    setReturnToReview(false);
    if (place?.location) {
      setDropoffPin(place.location);
      setDropoffSource("saved");
    }
    setReceipt(null);
    setErrandVoucher(null);
    setDropoffProof(null);
    setDescription("");
    setBudget("");
    setDropoff(savedDropoff);
    setPickupHint("");
    setStorePin(null);
    setPickedStore(null);
    setStoreOwn(false);
    setStoreMode("any");
    setQuote(null);
  }

  /** The picked store goes on the errand; a store pinned and named by hand is added first (pending, F2.7). */
  async function linkStore(errandId: string) {
    if (storeMode !== "pin" || !storePin) return;
    let storeId = pickedStore?.id ?? null;
    if (!storeId && storeOwn) {
      const checked = checkStoreInput({ name: pickupHint, category, note: null, hours: null });
      if (!("store" in checked)) return;
      const added = await addStore({ name: checked.store.name, category: checked.store.category, pin: storePin, note: null });
      storeId = added.store?.id ?? null;
    }
    if (!storeId) return;
    const linked = await setErrandStore(errandId, storeId);
    if (linked.error) await setErrandStore(errandId, storeId);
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
        onBack={() => goBack("/(customer)/(tabs)")}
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
          onChoice: (choice) => {
            setChoiceTouched(true);
            setPaymentChoice(choice);
          },
          capHint: trust && goodsLimit !== null ? (overLimit ? newCustomerOverCapHint : newCustomerCapHint)(trust.settings) : null,
          payStoreNote:
            trust && overLimit && paymentChoice === SettlementMode.CustomerPaidSeller
              ? newCustomerOverCapHint(trust.settings)
              : null,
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
            // Padeliver (and a store pinned by hand) go straight to the map; a Pabili first shows the store list.
            if (mode === "pin" && !storePin && (padeliver || storeOwn)) setPicking("pickup");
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
        errandVoucher={created ? errandVoucherDiscount(errandVoucher ? [errandVoucher] : [], created.deliveryFeeCentavos) : null}
        riderDiscount={(feeCentavos: number) =>
          errandVoucherDiscount(errandVoucher ? [errandVoucher] : [], feeCentavos)?.discountCentavos ?? 0
        }
        riders={riders}
        matching={matching}
        selectingId={selectingId}
        busy={busy}
        refreshing={refreshing}
        error={error}
        errorToken={errorState?.token}
        errorField={errorState?.field}
        riderError={riderError ?? (created?.status === ErrandStatus.AwaitingRider ? (placedNotice ?? handedBack ?? sukiMiss) : null)}
        budgetRequest={
          budgetRequest && created
            ? {
                request: budgetRequest,
                doorEstimateCentavos: budgetDoorEstimateCentavos(
                  created,
                  budgetRequest,
                  errandVoucherDiscount(errandVoucher ? [errandVoucher] : [], created.deliveryFeeCentavos)?.discountCentavos,
                ),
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
        handoff={handoff && created && handoff.errandId === created.id ? handoff : null}
        riderName={activeRiderId && activeRider?.riderId === activeRiderId ? activeRider.name : null}
        onSelectRider={(id) => void onSelectRider(id)}
        onReloadRiders={() => created && void loadRiders(created)}
        fastest={
          created && created.status === ErrandStatus.AwaitingRider
            ? {
                enabled: created.fareBasis !== "rider_store_dropoff",
                status: fastest.status,
                secondsLeft: fastestSecondsLeft,
                round: fastest.round,
                busy: fastestBusy,
                onRequest: () => void onRequestFastest(),
              }
            : null
        }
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
        cancelReason={cancelReason?.errandId === cancelledId ? cancelReason.text : null}
        problem={{ state: problemState?.errandId === deliveredId ? problemState : null, onSubmit: onSubmitProblem }}
        suki={{
          state: sukiState?.riderId === deliveredRiderId ? sukiState : null,
          onAdd: onAddSuki,
          onManage: () => router.push("/sukis" as Href),
        }}
        pinnedSuki={pinned && pinnedName ? { name: pinnedName, onClear: clearPinned } : null}
        stepper={
          padeliver
            ? null
            : {
                step,
                onContinue,
                onStepBack,
                onEdit: onEditStep,
                recent,
                onRecent: onRecentOrder,
                photos: {
                  list: photos,
                  onAdd: (source) => void onAddPhoto(source),
                  onRemove: onRemovePhoto,
                  onRetry: onRetryPhoto,
                  max: PHASE1_BOGO.itemPhotosMax,
                },
                categoryLabel: CATEGORIES.find((c) => c.value === category)?.label ?? "Other",
                dropoff: {
                  savedLabel: place ? savedDropoff : null,
                  savedNeedsPin: place != null && !place.location,
                  source: dropoffSource,
                  onSaved: onSavedDropoff,
                  onHere: () => void onHereDropoff(),
                  locating,
                  onMap: () => setPicking("dropoff"),
                },
                store: {
                  directory,
                  picked: pickedStore,
                  own: storeOwn,
                  onPick: pickStore,
                  onClear: clearStore,
                  onPinOwn: () => {
                    clearStore();
                    setStoreOwn(true);
                    setPicking("pickup");
                  },
                  onBackToList: () => {
                    clearStore();
                    setStoreOwn(false);
                  },
                },
              }
        }
        onOrderAgain={
          created &&
          created.kind === RequestKind.Pabili &&
          (created.status === ErrandStatus.Delivered || created.status === ErrandStatus.Cancelled)
            ? onOrderAgain
            : undefined
        }
      />
      <PinPickerModal
        visible={picking != null}
        kind={picking === "pickup" ? "pickup" : "dropoff"}
        title={picking === "pickup" ? (padeliver ? "Pin the pickup" : "Pin the store") : "Pin your drop-off"}
        initial={picking === "pickup" ? (storePin ?? dropoffPin) : dropoffPin}
        onClose={() => setPicking(null)}
        onConfirm={(point) => {
          if (picking === "pickup") {
            setStorePin(point);
            // Moved away from the picked store: it is no longer that store.
            if (pickedStore && !pinMatchesStore(point, pickedStore.location)) {
              setPickedStore(null);
              setStoreOwn(true);
            }
          }
          else {
            setDropoffPin(point);
            setDropoffSource(picking === "saved" ? "saved" : "map");
          }
          setPicking(null);
        }}
      />
    </>
  );
}
