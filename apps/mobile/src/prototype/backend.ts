/**
 * In-memory stand-in for Supabase, used only in prototype mode (see ./mode).
 * Mirrors the server rules the screens rely on (tier caps, KYC completeness,
 * cash-at-door minimum) and fakes the other side of each flow with time:
 * ops approves a submitted rider after a few seconds, and a customer's
 * errand advances on its own once a rider is picked.
 *
 * Nothing here touches the network. State resets when the app reloads.
 */
import {
  CUSTOMER_PRIVACY_VERSION,
  ErrandStatus,
  isRiderTrackable,
  KYC_CONSENT_VERSION,
  KycDocumentReviewStatus,
  KycEventType,
  KycStatus,
  PHASE1_BOGO,
  RequestKind,
  canEditKyc,
  commissionOnDeliveryCentavos,
  computeDeliveryFeeCentavos,
  defaultFareConfig,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
  estimateRoadMeters,
  haversineMeters,
  isLicenseExpired,
  missingSubmitKycKinds,
  missingVehicleFields,
  newCustomerGoodsLimit,
  phpToCentavos,
  pricingMeters,
  serviceFeeCentavos,
  tierCapForVehicle,
  validateCustomerName,
  validateRiderIdentity,
  type AppSide,
  type CustomerTrustSettings,
  isOverGoodsCap,
  type KycDocumentKind,
  type LatLng,
  type RiderIdentityInput,
  SettlementMode,
  type VehicleTier,
  discountCentavos,
  normalizePromoCode,
  pickBestVoucher,
  type VoucherKind,
  canReportProblem,
  problemReportDeadline,
  type ProblemKind,
  RideType,
  TRICYCLE_MAX_PASSENGERS,
  manilaToday,
  requiredRidePermitKinds,
  rideApplicationNeedsReview,
  ridePermitNeedsExpiry,
} from "@norte/shared";

import { pesoFromCentavos } from "../features/shared/money";
import type { BudgetRequest } from "@/lib/budget-requests";
import type { CustomerAddress } from "@/lib/customer-address";
import type { CreditLedgerRow, CreditSummaryWithMethods, TopupRequestRow, TopupSettings } from "@/lib/rider-credit";
import type { DeliveryQuote, RiderFeeQuote } from "@/lib/delivery-quote";
import type { ErrandReceiptRow } from "@/lib/errand-receipts";
import type { ErrandCustomer, ErrandRow, FastestOfferState, NearbyRider, PabiliCategory } from "@/lib/errands";
import type { PastJob } from "@/lib/rider-earnings";
import type { RiderErrorKind } from "@/lib/rider-errors";
import type { RiderKycDocumentRow } from "@/lib/kyc-upload";
import type { RiderPresenceRow } from "@/lib/rider-presence";
import type { RiderProfileRow } from "@/lib/rider-profile";
import type { RiderKycEvent } from "@/lib/rider-events";
import type { RiderVehicleDetails } from "@/lib/rider-vehicle";
import type { DeleteAccountResult } from "@/lib/account-deletion";
import type { MyVoucher } from "@/lib/vouchers";
import type { ProblemReport, ProblemReportState } from "@/lib/problem-reports";

import { protoDelay } from "./mode";
import { SAMPLE_RIDERS, sampleErrandCustomer, sampleIncomingJobs } from "./mocks";

export const PROTO_USER_ID = "prototype-user";
export const PROTO_ZONE_ID = "prototype-zone-bogo";
/** Plaza area, Bogo City — used instead of real GPS. */
export const PROTO_COORDS = { lng: 124.0047, lat: 11.0517, accuracyMeters: 12 };

/** Customer errand timeline after a rider is picked (ms since pick). */
const CUSTOMER_TIMELINE: { at: number; status: ErrandStatus }[] = [
  { at: 0, status: ErrandStatus.AwaitingConfirm },
  { at: 3_000, status: ErrandStatus.Confirmed },
  { at: 8_000, status: ErrandStatus.Purchasing },
  { at: 14_000, status: ErrandStatus.InTransit },
  { at: 22_000, status: ErrandStatus.Delivered },
];

type Store = {
  profile: RiderProfileRow | null;
  identity: RiderIdentityInput | null;
  /** Remark history, newest last (mirrors rider_kyc_events). */
  events: RiderKycEvent[];
  displayName: string | null;
  presence: RiderPresenceRow | null;
  docs: RiderKycDocumentRow[];
  vehicle: RiderVehicleDetails | null;
  errands: Map<string, ErrandRow>;
  pickedAt: Map<string, number>;
  receipts: Map<string, ErrandReceiptRow>;
  /** Drop-off photo per errand (ADR-031). */
  dropoffProofs: Map<string, { storagePath: string; createdAt: string }>;
  /** Wrong-pin reports as `${errandId}:${pin}`. */
  pinReports: Set<string>;
  /** "I'm here" and the handoff code per errand (ADR-050/051). */
  door: Map<string, { arrivedAt: string | null; wrongTries: number; locked: boolean; checked: boolean; flagged: string[] }>;
  /** F2.1: uploaded item photos (path → shown as a placeholder picture), and the ones attached to each errand. */
  itemUploads: Set<string>;
  itemPhotos: Map<string, string[]>;
  /** Seller-paid proof per Padeliver errand. */
  sellerProofs: Map<string, { storagePath: string | null; note: string | null }>;
  incomingSeeded: boolean;
  /** Delivered jobs, newest first (mirrors errand_settlements). */
  settlements: PastJob[];
  /** Commission credit (ADR-028), newest last. */
  ledger: CreditLedgerRow[];
  topups: TopupRequestRow[];
  /** Stars the prototype customer gave, per errand (F7.3). */
  ratings: Map<string, number>;
  /** The prototype customer's suki riders (F9.5), by rider id. */
  sukis: Map<string, { createdAt: string }>;
  seq: number;
};

const store: Store = {
  profile: null,
  identity: null,
  events: [],
  displayName: null,
  presence: null,
  docs: [],
  vehicle: null,
  errands: new Map(),
  pickedAt: new Map(),
  receipts: new Map(),
  dropoffProofs: new Map(),
  pinReports: new Set(),
  door: new Map(),
  itemUploads: new Set(),
  // F2.1 — the sample job shown first in the rider gallery (lechon manok) came with two photos from the customer.
  itemPhotos: new Map([["demo-job-2", ["proto/list.jpg", "proto/shelf.jpg"]]]),
  sellerProofs: new Map(),
  incomingSeeded: false,
  settlements: [],
  ratings: new Map(),
  // Ana is already a suki, so the Home row and direct booking can be tried at once.
  sukis: new Map([["demo-rider-2", { createdAt: "2026-11-20T08:00:00.000Z" }]]),
  // Starts with enough to go online, so the prototype rider can try jobs at once.
  ledger: [
    {
      id: "credit-0",
      entry: "adjustment",
      amountCentavos: 30_000,
      jobId: null,
      reason: "Prototype starting credit",
      createdAt: new Date().toISOString(),
    },
  ],
  topups: [],
  seq: 1,
};

const nowIso = () => new Date().toISOString();
const nextId = (prefix: string) => `${prefix}-${store.seq++}`;
const peso = (centavos: number) => `₱${(centavos / 100).toLocaleString("en-PH")}`;

/** Stand-in for a camera capture on web (no camera there). */
export async function simulatedCapture(): Promise<{ uri: string; mimeType: string }> {
  await protoDelay(400);
  return { uri: "prototype://photo.jpg", mimeType: "image/jpeg" };
}

/* ------------------------------------------------------------------ */
/* Rider profile & KYC                                                 */
/* ------------------------------------------------------------------ */

/**
 * Simulated ops approval, only when asked (the review screen's prototype
 * button). It used to approve by itself 5 s after submit, which looked like
 * a real app letting unapproved riders in.
 */
/** F7.4 — sample support contact so the Contact Norte buttons show in prototype builds (never on hosted). */
export function supportContact(): { phone: string | null; facebookUrl: string | null } {
  return { phone: "09170000000", facebookUrl: "https://m.me/norte.prototype" };
}

export function simulateOpsApproval() {
  const p = store.profile;
  if (!p || p.kycStatus !== KycStatus.Pending) return;
  store.profile = { ...p, kycStatus: KycStatus.Approved };
  store.docs = store.docs.map((d) => ({ ...d, reviewStatus: KycDocumentReviewStatus.Approved }));
  for (const doc of store.docs) logEvent(KycEventType.DocumentApproved, { documentKind: doc.kind });
  logEvent(KycEventType.Approved);
}

function logEvent(event: KycEventType, extra: { documentKind?: string; note?: string } = {}) {
  store.events.push({
    id: nextId("event"),
    event,
    documentKind: extra.documentKind ?? null,
    note: extra.note ?? null,
    createdAt: nowIso(),
  });
}

export async function fetchRiderKycEvents(): Promise<RiderKycEvent[]> {
  await protoDelay(200);
  return [...store.events].reverse();
}

export async function fetchOwnRiderProfile(): Promise<RiderProfileRow | null> {
  await protoDelay(250);
  return store.profile;
}

/** Mirrors rider_register (F1.8): creates the draft, or changes the tier while it is editable. */
export async function registerRider(vehicleTier: VehicleTier): Promise<{ error?: string }> {
  await protoDelay();
  if (store.profile && !canEditKyc(store.profile.kycStatus)) {
    return { error: "Your application is locked while it is under review." };
  }
  store.profile = {
    profileId: PROTO_USER_ID,
    vehicleTier,
    kycStatus: store.profile?.kycStatus ?? KycStatus.Draft,
    pabiliEnabled: store.profile?.pabiliEnabled ?? true,
    padeliverEnabled: store.profile?.padeliverEnabled ?? true,
    kycSubmittedAt: store.profile?.kycSubmittedAt ?? null,
    kycConsentAt: store.profile?.kycConsentAt ?? null,
    kycConsentVersion: store.profile?.kycConsentVersion ?? null,
    kycStatusNote: store.profile?.kycStatusNote ?? null,
  };
  return {};
}

export async function fetchRiderIdentity(): Promise<RiderIdentityInput | null> {
  await protoDelay(200);
  return store.identity;
}

/** Mirrors rider_save_identity: validated, and locked once submitted. */
export async function saveRiderIdentity(input: RiderIdentityInput): Promise<{ error?: string }> {
  await protoDelay();
  if (!store.profile) return { error: "Choose your vehicle tier first." };
  if (!canEditKyc(store.profile.kycStatus)) {
    return { error: "Your application is locked while it is under review." };
  }
  const errors = validateRiderIdentity(input);
  const first = Object.values(errors)[0];
  if (first) return { error: first };
  store.identity = { ...input };
  store.displayName = [input.firstName, input.lastName].join(" ").trim();
  return {};
}

export async function setRiderServiceToggles(input: {
  pabiliEnabled: boolean;
  padeliverEnabled: boolean;
}): Promise<{ profile?: RiderProfileRow; error?: string }> {
  await protoDelay(300);
  if (!store.profile) return { error: "Finish rider registration first." };
  store.profile = { ...store.profile, ...input };
  return { profile: store.profile };
}

export async function acceptKycConsent(): Promise<{ error?: string }> {
  await protoDelay(200);
  if (!store.profile) return { error: "Finish your profile first." };
  store.profile = { ...store.profile, kycConsentAt: nowIso(), kycConsentVersion: KYC_CONSENT_VERSION };
  return {};
}

export async function uploadKycDocument(input: { kind: KycDocumentKind }): Promise<{ error?: string }> {
  await protoDelay(700);
  if (!store.profile) return { error: "Finish your profile first." };
  const row: RiderKycDocumentRow = {
    kind: input.kind,
    mimeType: "image/jpeg",
    reviewStatus: KycDocumentReviewStatus.Pending,
    reviewNote: null,
    uploadedAt: nowIso(),
  };
  store.docs = [...store.docs.filter((d) => d.kind !== input.kind), row];
  // Replacing a document re-opens review, as on the server.
  if (store.profile.kycStatus !== KycStatus.Draft) {
    store.profile = { ...store.profile, kycStatus: KycStatus.Draft, kycSubmittedAt: null };
  }
  return {};
}

export async function fetchKycDocuments(): Promise<RiderKycDocumentRow[]> {
  await protoDelay(250);
  return store.docs;
}

export async function fetchRiderVehicleDetails(): Promise<RiderVehicleDetails | null> {
  await protoDelay(250);
  return store.vehicle;
}

export async function saveRiderVehicleDetails(input: RiderVehicleDetails): Promise<{ error?: string }> {
  await protoDelay();
  if (!store.profile) return { error: "Finish your profile first." };
  const clean = Object.fromEntries(
    Object.entries(input).map(([k, v]) => [k, typeof v === "string" ? v.trim() || null : v]),
  ) as RiderVehicleDetails;
  const missing = missingVehicleFields(store.profile.vehicleTier, clean);
  if (missing.length > 0) return { error: `Fill in every required field (${missing.length} missing).` };
  if (clean.licenseExpiry && isLicenseExpired(clean.licenseExpiry)) {
    return { error: "That driver's license has expired — renew it before applying." };
  }
  store.vehicle = { ...clean, riderId: PROTO_USER_ID };
  return {};
}

export async function submitRiderKyc(): Promise<{ error?: string }> {
  await protoDelay(600);
  const p = store.profile;
  if (!p) return { error: "Finish your profile first." };
  if (!store.identity) return { error: "Add your name and ID number first." };
  if (!p.kycConsentAt) return { error: "Consent is missing — retake a document so we can record it." };
  const usable = store.docs.filter((d) => d.reviewStatus !== KycDocumentReviewStatus.Rejected).map((d) => d.kind);
  if (missingSubmitKycKinds(p.vehicleTier, usable).length > 0) return { error: "Some photos are still missing." };
  if (missingVehicleFields(p.vehicleTier, store.vehicle).length > 0) return { error: "Some unit details are still missing." };
  store.profile = { ...p, kycStatus: KycStatus.Pending, kycSubmittedAt: nowIso() };
  logEvent(KycEventType.Submitted);
  return {};
}

/* ------------------------------------------------------------------ */
/* Rider presence                                                      */
/* ------------------------------------------------------------------ */

function presence(): RiderPresenceRow {
  if (!store.presence) {
    store.presence = {
      riderId: PROTO_USER_ID,
      zoneId: PROTO_ZONE_ID,
      online: false,
      declaredCashCentavos: 0,
      reservedFloatCentavos: 0,
      lastLocationAt: null,
    };
  }
  return store.presence;
}

export async function fetchDeliveryFromCentavos(): Promise<number | null> {
  return PHASE1_BOGO.deliveryFeeBasePhp * 100;
}

export async function fetchBogoZoneId(): Promise<string> {
  await protoDelay(150);
  return PROTO_ZONE_ID;
}

export async function fetchOwnRiderPresence(): Promise<RiderPresenceRow | null> {
  await protoDelay(250);
  return store.profile ? presence() : null;
}

export async function declareRiderCashPhp(amountPhp: number): Promise<{ presence?: RiderPresenceRow; error?: string }> {
  await protoDelay();
  if (!store.profile) return { error: "Finish rider registration first." };
  // Same rule as rider_update_declared_cash.
  if (store.profile.kycStatus !== KycStatus.Approved) {
    return { error: "Your rider account must be approved first." };
  }
  if (!Number.isFinite(amountPhp) || amountPhp < 0) return { error: "Enter the cash you're carrying, in pesos." };
  const cap = tierCapForVehicle(store.profile.vehicleTier);
  if (amountPhp > cap) return { error: `Your tier caps cash on hand at ₱${cap.toLocaleString("en-PH")}.` };
  store.presence = { ...presence(), declaredCashCentavos: Math.round(amountPhp * 100) };
  return { presence: store.presence };
}

export async function setRiderOnline(input: { online: boolean }): Promise<{ presence?: RiderPresenceRow; error?: string }> {
  await protoDelay(600);
  if (input.online && store.profile?.kycStatus !== KycStatus.Approved) {
    return { error: "Verification must be approved before you go online." };
  }
  // Same rule as rider_set_online (ADR-028).
  if (input.online && creditAvailable() < PROTO_MIN_ONLINE_CENTAVOS) {
    return { error: `Top up at least ${peso(PROTO_MIN_ONLINE_CENTAVOS)} of credit to go online.` };
  }
  store.presence = {
    ...presence(),
    online: input.online,
    lastLocationAt: input.online ? nowIso() : presence().lastLocationAt,
  };
  return { presence: store.presence };
}

export async function pushRiderLocation(): Promise<{ presence?: RiderPresenceRow; error?: string }> {
  await protoDelay(300);
  if (!presence().online) return { error: "Go online first to share your location." };
  store.presence = { ...presence(), lastLocationAt: nowIso() };
  return { presence: store.presence };
}

/* ------------------------------------------------------------------ */
/* Commission credit (ADR-028)                                         */
/* ------------------------------------------------------------------ */

const PROTO_MIN_ONLINE_CENTAVOS = PHASE1_BOGO.commissionWalletMinBalancePhp * 100;
const PROTO_TOPUP_SETTINGS: TopupSettings = {
  gcashAccountName: "Norte Prototype",
  gcashNumber: "09170000000",
  topupMinCentavos: PHASE1_BOGO.creditTopupMinPhp * 100,
  topupMaxCentavos: PHASE1_BOGO.creditTopupMaxPhp * 100,
};

function creditAvailable(): number {
  return store.ledger.reduce((sum, row) => sum + row.amountCentavos, 0);
}

export async function fetchCreditSummary(): Promise<CreditSummaryWithMethods> {
  await protoDelay(200);
  return {
    availableCentavos: creditAvailable(),
    heldCentavos: 0,
    minOnlineCentavos: PROTO_MIN_ONLINE_CENTAVOS,
    // Like rider_credit_summary: manual top-ups waiting for ops only.
    pendingTopupCentavos: store.topups
      .filter((t) => t.status === "pending" && t.method === "gcash_manual")
      .reduce((sum, t) => sum + t.amountCentavos, 0),
    onlineEnabled: true,
    manualEnabled: true,
  };
}

export async function fetchTopupSettings(): Promise<TopupSettings> {
  await protoDelay(150);
  return PROTO_TOPUP_SETTINGS;
}

export async function fetchOwnTopups(): Promise<TopupRequestRow[]> {
  await protoDelay(200);
  return [...store.topups].reverse();
}

export async function fetchCreditHistory(): Promise<CreditLedgerRow[]> {
  await protoDelay(200);
  return [...store.ledger].reverse();
}

export async function requestTopup(amountCentavos: number, reference: string): Promise<{ error?: string }> {
  await protoDelay();
  // Same limits as rider_request_topup.
  if (store.topups.filter((t) => t.status === "pending" && t.method === "gcash_manual").length >= 3) {
    return { error: "You already have 3 top-ups waiting. Wait for Norte to check them." };
  }
  if (store.topups.some((t) => t.gcashReference === reference && t.status !== "rejected")) {
    return { error: "That GCash reference number was already sent." };
  }
  store.topups.push({
    id: nextId("topup"),
    amountCentavos,
    method: "gcash_manual",
    gcashReference: reference,
    status: "pending",
    reviewNote: null,
    checkoutUrl: null,
    expiresAt: null,
    createdAt: nowIso(),
  });
  return {};
}

function creditTopup(t: TopupRequestRow): TopupRequestRow {
  store.ledger.push({
    id: nextId("credit"),
    entry: "topup",
    amountCentavos: t.amountCentavos,
    jobId: null,
    reason: null,
    createdAt: nowIso(),
  });
  return { ...t, status: "approved" };
}

/** Simulated ops review of manual top-ups, only when asked (the credit screen's prototype button). */
export function simulateTopupApproval() {
  store.topups = store.topups.map((t) =>
    t.status === "pending" && t.method === "gcash_manual" ? creditTopup(t) : t,
  );
}

/** Like payment_settings.online_payment_expiry_minutes' default. */
const PROTO_CHECKOUT_MINUTES = 30;
/** Fake online payments already checked once: the next check finds them paid. */
const protoPolledTopups = new Set<string>();

/**
 * Pay online, faked (F6.3): same limits and one-unpaid-payment rule as rider_start_online_topup. The checkout
 * URL is not a real page (the app opens nothing in PROTOTYPE_MODE); `fetchTopup` finds it paid on its second check.
 */
export async function startOnlineTopup(
  amountCentavos: number,
): Promise<{ topupId?: string; checkoutUrl?: string; error?: string }> {
  await protoDelay();
  const { topupMinCentavos, topupMaxCentavos } = PROTO_TOPUP_SETTINGS;
  if (!Number.isInteger(amountCentavos) || amountCentavos <= 0) return { error: "Enter an amount." };
  if (amountCentavos < topupMinCentavos) return { error: `Top up at least ${peso(topupMinCentavos)}.` };
  if (amountCentavos > topupMaxCentavos) return { error: `Top up at most ${peso(topupMaxCentavos)} at a time.` };
  const open = store.topups.find((t) => t.method === "paymongo" && t.status === "pending");
  if (open && open.amountCentavos === amountCentavos && open.checkoutUrl) {
    return { topupId: open.id, checkoutUrl: open.checkoutUrl };
  }
  if (open) store.topups = store.topups.map((t) => (t.id === open.id ? { ...t, status: "cancelled" } : t));
  const id = nextId("topup");
  const checkoutUrl = `https://checkout.norte.test/${id}`;
  store.topups.push({
    id,
    amountCentavos,
    method: "paymongo",
    gcashReference: null,
    status: "pending",
    reviewNote: null,
    checkoutUrl,
    expiresAt: new Date(Date.now() + PROTO_CHECKOUT_MINUTES * 60_000).toISOString(),
    createdAt: nowIso(),
  });
  return { topupId: id, checkoutUrl };
}

export async function cancelOnlineTopup(topupId: string): Promise<{ error?: string }> {
  await protoDelay(200);
  const row = store.topups.find((t) => t.id === topupId && t.method === "paymongo");
  if (!row) return { error: "We couldn't find that top-up. Pull down to refresh." };
  if (row.status === "pending") {
    store.topups = store.topups.map((t) => (t.id === topupId ? { ...t, status: "cancelled" } : t));
  }
  return {};
}

export async function fetchTopup(topupId: string): Promise<{ row?: TopupRequestRow; error?: string }> {
  await protoDelay(150);
  const row = store.topups.find((t) => t.id === topupId);
  if (!row) return { error: "We couldn't find that top-up. Pull down to refresh." };
  if (row.method !== "paymongo" || row.status !== "pending") return { row };
  if (!protoPolledTopups.has(topupId)) {
    protoPolledTopups.add(topupId);
    return { row };
  }
  const paid = creditTopup(row);
  store.topups = store.topups.map((t) => (t.id === topupId ? paid : t));
  return { row: paid };
}

/* ------------------------------------------------------------------ */
/* Customer errands                                                    */
/* ------------------------------------------------------------------ */

/** Advance a picked errand along the simulated timeline. */
function tick(errand: ErrandRow): ErrandRow {
  const picked = store.pickedAt.get(errand.id);
  if (picked == null) return errand;
  const elapsed = Date.now() - picked;
  const step = [...CUSTOMER_TIMELINE].reverse().find((s) => elapsed >= s.at);
  if (!step || step.status === errand.status) return errand;
  const next = { ...errand, status: step.status };
  if (
    (step.status === ErrandStatus.InTransit || step.status === ErrandStatus.Delivered) &&
    !store.receipts.has(errand.id)
  ) {
    // The simulated rider bought slightly under budget.
    store.receipts.set(errand.id, {
      id: nextId("receipt"),
      errandId: errand.id,
      storagePath: "prototype/receipt.jpg",
      mimeType: "image/jpeg",
      goodsTotalCentavos: Math.round(errand.estimatedGoodsCentavos * 0.95),
      createdAt: nowIso(),
    });
  }
  store.errands.set(errand.id, next);
  return next;
}

/** F1.2 — the pilot defaults stand in for `payment_settings`. */
const PROTO_TRUST_SETTINGS: CustomerTrustSettings = {
  goodsCapCentavos: phpToCentavos(PHASE1_BOGO.newCustomerGoodsCapPhp),
  untilDelivered: PHASE1_BOGO.newCustomerUntilDelivered,
};

function protoDeliveredCount(): number {
  return [...store.errands.values()].map(tick).filter((e) => e.status === ErrandStatus.Delivered).length;
}

export async function fetchCustomerTrust(): Promise<{ settings: CustomerTrustSettings; deliveredCount: number }> {
  await protoDelay(150);
  return { settings: PROTO_TRUST_SETTINGS, deliveredCount: protoDeliveredCount() };
}

/** Same refusal as `customer_order_gate` on the server. */
function protoStarterCapError(settlementMode: SettlementMode, goodsCentavos: number): string | null {
  // Same as the server (ADR-033): no prefund until F6.2, for every customer.
  if (settlementMode === SettlementMode.CustomerPrefundRider) return "This payment option isn't available yet.";
  if (settlementMode !== SettlementMode.RiderFrontsCod) return null;
  const limit = newCustomerGoodsLimit(protoDeliveredCount(), PROTO_TRUST_SETTINGS);
  if (limit === null) return null;
  const { untilDelivered } = PROTO_TRUST_SETTINGS;
  const until = `until ${untilDelivered} ${untilDelivered === 1 ? "errand is" : "errands are"} delivered`;
  if (goodsCentavos > limit) {
    return (
      `New customers can order up to ${pesoFromCentavos(limit)} of items with cash on delivery ${until}. ` +
      "Choose 'I'll pay the store myself' to order more."
    );
  }
  // 20251231090000: one open COD Pabili while new.
  const openCod = [...store.errands.values()].map(tick).some(
    (e) =>
      e.kind === RequestKind.Pabili &&
      e.settlementMode === SettlementMode.RiderFrontsCod &&
      PROTO_OPEN_STATUSES.includes(e.status),
  );
  return openCod
    ? `New customers can have one cash on delivery order at a time ${until}. ` +
        "Wait for your current order, or choose 'I'll pay the store myself'."
    : null;
}

const PROTO_OPEN_STATUSES: readonly string[] = [
  ErrandStatus.AwaitingRider,
  ErrandStatus.AwaitingConfirm,
  ErrandStatus.Confirmed,
  ErrandStatus.Purchasing,
  ErrandStatus.PickingUp,
  ErrandStatus.InTransit,
];

/* Delivery quotes (F3.3): same pricing rule as the server, default fare. */
// Sample service fee bands so the prototype shows the fee (the pilot default is none).
const PROTO_FARE = {
  ...defaultFareConfig(),
  serviceFeeBands: [
    { overCentavos: 50_000, feeCentavos: 1_000 },
    { overCentavos: 150_000, feeCentavos: 2_000 },
  ],
};
const ROAD_FACTOR_PERMILLE = 1300;
type ProtoQuote = DeliveryQuote & { kind: RequestKind; pickup: LatLng | null; dropoff: LatLng; used: boolean };
const protoQuotes = new Map<string, ProtoQuote>();

export async function quoteDelivery(input: {
  kind: RequestKind;
  dropoff: LatLng;
  pickup?: LatLng | null;
  estimatedGoodsCentavos?: number | null;
}): Promise<{ quote?: DeliveryQuote; error?: string }> {
  await protoDelay(450);
  const goods = input.kind === RequestKind.Pabili ? (input.estimatedGoodsCentavos ?? 0) : 0;
  const pickup = input.pickup ?? null;
  let meters: number | null = null;
  let fee = PROTO_FARE.noStoreFeeCentavos;
  if (pickup) {
    meters = estimateRoadMeters(Math.round(haversineMeters(pickup, input.dropoff)), ROAD_FACTOR_PERMILLE);
    const priced = computeDeliveryFeeCentavos(PROTO_FARE, pricingMeters(meters));
    if (priced == null) return { error: "That's farther than we deliver in Bogo City." };
    fee = priced;
  }
  const quote: ProtoQuote = {
    id: nextId("quote"),
    feeCentavos: fee,
    serviceFeeCentavos: serviceFeeCentavos(PROTO_FARE.serviceFeeBands, goods),
    goodsCentavos: goods,
    distanceMeters: meters,
    distanceSource: pickup ? "estimate" : "none",
    fareBasis: pickup ? PROTO_FARE.distanceBasis : "store_to_dropoff",
    expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    ...protoVoucherPreview(fee),
    kind: input.kind,
    pickup,
    dropoff: input.dropoff,
    used: false,
  };
  protoQuotes.set(quote.id, quote);
  const { kind: _k, pickup: _p, dropoff: _d, used: _u, ...publicQuote } = quote;
  return { quote: publicQuote };
}

export async function quoteRiderFees(errandId: string): Promise<{ fees?: RiderFeeQuote[]; error?: string }> {
  await protoDelay(600);
  const errand = store.errands.get(errandId);
  if (!errand) return { error: "That request no longer exists." };
  const fees: RiderFeeQuote[] = [];
  for (const r of SAMPLE_RIDERS) {
    const fee = computeDeliveryFeeCentavos(PROTO_FARE, (errand.distanceMeters ?? 0) + r.distanceMeters);
    if (fee == null) continue;
    fees.push({
      quoteId: `proto-rider-quote-${r.riderId}`,
      riderId: r.riderId,
      feeCentavos: fee,
      riderLegMeters: r.distanceMeters,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
  }
  return { fees };
}

export async function selectRiderAtFee(
  errandId: string,
  riderQuoteId: string,
): Promise<{ errand?: ErrandRow; error?: string }> {
  const riderId = riderQuoteId.replace("proto-rider-quote-", "");
  const errand = store.errands.get(errandId);
  const fees = errand ? (await quoteRiderFees(errandId)).fees ?? [] : [];
  const picked = fees.find((f) => f.riderId === riderId);
  if (errand && picked) store.errands.set(errandId, { ...errand, deliveryFeeCentavos: picked.feeCentavos });
  return selectRider(errandId, riderId);
}

export async function createPadeliverErrand(input: {
  quoteId: string;
  description: string;
  dropoffLandmark: string;
  pickupHint?: string;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(700);
  if (protoCustomerOnHold) return { error: PROTO_ON_HOLD_ERROR };
  const quote = protoQuotes.get(input.quoteId);
  if (!quote) return { error: "That fee quote was not found. Check the fee again." };
  if (quote.used) return { error: "That fee quote was already used. Check the fee again." };
  if (Date.parse(quote.expiresAt) < Date.now()) return { error: "That fee quote expired. Check the fee again." };
  quote.used = true;
  const errand: ErrandRow = {
    id: nextId("errand"),
    kind: RequestKind.Padeliver,
    status: ErrandStatus.AwaitingRider,
    settlementMode: SettlementMode.CustomerPaidSeller,
    estimatedGoodsCentavos: 0,
    deliveryFeeCentavos: quote.feeCentavos,
    serviceFeeCentavos: 0,
    description: input.description,
    dropoffLandmark: input.dropoffLandmark,
    pickupHint: input.pickupHint ?? null,
    confirmExpiresAt: null,
    fareBasis: quote.fareBasis,
    distanceMeters: quote.distanceMeters,
    pickupPoint: quote.pickup,
    dropoffPoint: quote.dropoff,
    goodsCapCentavos: null,
  };
  store.errands.set(errand.id, errand);
  return { errand };
}

export async function createPabiliErrand(input: {
  quoteId: string;
  description: string;
  category: PabiliCategory;
  estimatedGoodsCentavos: number;
  dropoffLandmark: string;
  pickupHint?: string;
  settlementMode: SettlementMode;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(700);
  if (protoCustomerOnHold) return { error: PROTO_ON_HOLD_ERROR };
  const quote = protoQuotes.get(input.quoteId);
  if (!quote) return { error: "That fee quote was not found. Check the fee again." };
  if (quote.used) return { error: "That fee quote was already used. Check the fee again." };
  if (Date.parse(quote.expiresAt) < Date.now()) return { error: "That fee quote expired. Check the fee again." };
  const capError = protoStarterCapError(input.settlementMode, input.estimatedGoodsCentavos);
  if (capError) return { error: capError };
  // Same rule as create_errand_v2 (ADR-029).
  const serviceFee = serviceFeeCentavos(PROTO_FARE.serviceFeeBands, input.estimatedGoodsCentavos);
  if (serviceFee !== quote.serviceFeeCentavos) {
    return { error: "Your budget changes the service fee. Check the fee again." };
  }
  quote.used = true;
  const errand: ErrandRow = {
    id: nextId("errand"),
    kind: RequestKind.Pabili,
    status: ErrandStatus.AwaitingRider,
    settlementMode: input.settlementMode,
    estimatedGoodsCentavos: input.estimatedGoodsCentavos,
    deliveryFeeCentavos: quote.feeCentavos,
    serviceFeeCentavos: serviceFee,
    description: input.description,
    dropoffLandmark: input.dropoffLandmark,
    pickupHint: input.pickupHint ?? null,
    confirmExpiresAt: null,
    fareBasis: quote.fareBasis,
    distanceMeters: quote.distanceMeters,
    pickupPoint: quote.pickup,
    dropoffPoint: quote.dropoff,
    // Same as create_errand_v2: the cap is recorded on a new customer's rider-fronted Pabili.
    goodsCapCentavos:
      input.settlementMode === SettlementMode.RiderFrontsCod
        ? newCustomerGoodsLimit(protoDeliveredCount(), PROTO_TRUST_SETTINGS)
        : null,
  };
  store.errands.set(errand.id, errand);
  return { errand };
}

export async function matchNearbyRiders(input: {
  kind: RequestKind;
  settlementMode: SettlementMode;
  estimatedGoodsCentavos: number;
}): Promise<{ riders?: NearbyRider[]; error?: string }> {
  await protoDelay(1_200);
  // Same rule as the server: only a rider-fronts-COD Pabili needs riders who can front the budget.
  const fronts = input.kind === RequestKind.Pabili && input.settlementMode === SettlementMode.RiderFrontsCod;
  return {
    riders: fronts
      ? SAMPLE_RIDERS.filter((r) => r.availableFloatCentavos >= input.estimatedGoodsCentavos)
      : SAMPLE_RIDERS,
  };
}

// F2.8 — Fastest rider offers (simulated: a nearby rider accepts after a few seconds).
const protoFastest = new Map<string, { round: number; expiresAt: string; startedAt: number; status: "offers_open" | "assigned" | "fallback" }>();

export async function requestFastestRider(
  errandId: string,
): Promise<{ offerCount?: number; round?: number | null; expiresAt?: string | null; error?: string }> {
  await protoDelay(500);
  const errand = store.errands.get(errandId);
  if (!errand) return { error: "That request no longer exists." };
  if (protoFastest.has(errandId)) return { error: "Fastest rider was already tried for this errand. Pick from the list." };
  const riders = (await matchNearbyRiders(errand)).riders ?? [];
  const expiresAt = new Date(Date.now() + PHASE1_BOGO.fastestRiderOfferSeconds * 1000).toISOString();
  if (riders.length === 0) {
    protoFastest.set(errandId, { round: 2, expiresAt, startedAt: Date.now(), status: "fallback" });
    return { offerCount: 0, round: 2, expiresAt: null };
  }
  protoFastest.set(errandId, { round: 1, expiresAt, startedAt: Date.now(), status: "offers_open" });
  return { offerCount: Math.min(riders.length, PHASE1_BOGO.fastestRiderOffers), round: 1, expiresAt };
}

export async function fetchFastestOfferState(errandId: string): Promise<{ data?: FastestOfferState; error?: string }> {
  await protoDelay(120);
  const fastest = protoFastest.get(errandId);
  const errand = store.errands.get(errandId);
  if (!fastest || !errand) return { data: { status: "none", round: null, offerCount: 0, expiresAt: null } };
  if (fastest.status === "offers_open" && Date.now() - fastest.startedAt > 6000) {
    const riders = (await matchNearbyRiders(errand)).riders ?? [];
    const first = riders[0];
    if (first) {
      await selectRider(errandId, first.riderId);
      fastest.status = "assigned";
    } else fastest.status = "fallback";
  }
  if (fastest.status === "assigned" || fastest.status === "fallback" || errand.status !== ErrandStatus.AwaitingRider) {
    return {
      data: {
        status: fastest.status === "fallback" ? "fallback" : "assigned",
        round: fastest.round,
        offerCount: 0,
        expiresAt: null,
      },
    };
  }
  return { data: { status: "offers_open", round: fastest.round, offerCount: 1, expiresAt: fastest.expiresAt } };
}

export async function fetchOpenOffers(): Promise<{ errands?: ErrandRow[]; error?: string }> {
  return { errands: [] };
}

export async function acceptOffer(_offerId: string): Promise<{ errand?: ErrandRow; error?: string }> {
  return { error: "That offer is no longer available." };
}

export async function declineOffer(_offerId: string): Promise<{ error?: string }> {
  return {};
}

export async function selectRider(errandId: string, riderId?: string): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(700);
  const errand = store.errands.get(errandId);
  if (!errand) return { error: "That request no longer exists." };
  store.pickedAt.set(errandId, Date.now());
  const next = {
    ...errand,
    riderId: riderId ?? errand.riderId ?? null,
    status: ErrandStatus.AwaitingConfirm,
    confirmExpiresAt: new Date(Date.now() + PHASE1_BOGO.riderConfirmTimeoutSeconds * 1000).toISOString(),
  };
  store.errands.set(errandId, next);
  return { errand: next };
}

export async function fetchErrand(errandId: string): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(400);
  const errand = store.errands.get(errandId);
  if (!errand) return { error: "That request no longer exists." };
  return { errand: tick(errand) };
}

export async function fetchErrandReceipt(errandId: string): Promise<{ receipt?: ErrandReceiptRow | null; error?: string }> {
  await protoDelay(250);
  return { receipt: store.receipts.get(errandId) ?? null };
}

export async function receiptSignedUrl(): Promise<{ url?: string; error?: string }> {
  await protoDelay(200);
  return { error: "Receipt photos aren't stored in the prototype." };
}

/* ------------------------------------------------------------------ */
/* Rider jobs                                                          */
/* ------------------------------------------------------------------ */

const isIncoming = (e: ErrandRow) => e.status === ErrandStatus.AwaitingConfirm && !store.pickedAt.has(e.id);
const isActive = (e: ErrandRow) =>
  [ErrandStatus.Confirmed, ErrandStatus.Purchasing, ErrandStatus.PickingUp, ErrandStatus.InTransit].includes(
    e.status as never,
  ) && !store.pickedAt.has(e.id);

export async function fetchIncomingErrands(): Promise<{ errands?: ErrandRow[]; error?: string }> {
  await protoDelay(400);
  // Customers "pick" this rider once they're online and verified.
  if (!store.incomingSeeded && presence().online && store.profile?.kycStatus === KycStatus.Approved) {
    store.incomingSeeded = true;
    for (const job of sampleIncomingJobs(Date.now())) {
      const id = nextId("job");
      store.errands.set(id, { ...job, id });
    }
  }
  return { errands: [...store.errands.values()].filter(isIncoming) };
}

export async function fetchActiveErrands(): Promise<{ errands?: ErrandRow[]; error?: string }> {
  await protoDelay(300);
  return { errands: [...store.errands.values()].filter(isActive) };
}

function update(errandId: string, patch: Partial<ErrandRow>): ErrandRow | undefined {
  const errand = store.errands.get(errandId);
  if (!errand) return undefined;
  const next = { ...errand, ...patch };
  store.errands.set(errandId, next);
  return next;
}

export async function acceptErrand(errandId: string): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(600);
  const errand = store.errands.get(errandId);
  if (!errand) return { error: "That job is no longer available." };
  if (errand.confirmExpiresAt && new Date(errand.confirmExpiresAt).getTime() < Date.now()) {
    return { error: "The confirm window expired — the customer will pick again." };
  }
  if ([...store.errands.values()].some(isActive)) return { error: "Finish your current job first." };
  return { errand: update(errandId, { status: ErrandStatus.Confirmed, confirmExpiresAt: null }) };
}

export async function declineErrand(errandId: string): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(400);
  return { errand: update(errandId, { status: ErrandStatus.AwaitingRider, confirmExpiresAt: null }) };
}

// F6.5 — budget requests, newest last.
const budgetRequests: BudgetRequest[] = [];

export function budgetRequestsFor(errandId: string): BudgetRequest[] {
  return budgetRequests.filter((r) => r.errandId === errandId).reverse().map((r) => ({ ...r }));
}

export async function requestBudget(
  errandId: string,
  goodsCentavos: number,
  note: string | null,
): Promise<{ request?: BudgetRequest; error?: string }> {
  await protoDelay(400);
  const errand = store.errands.get(errandId);
  if (!errand) return { error: "We couldn't find that errand." };
  for (const r of budgetRequests) if (r.errandId === errandId && r.status === "pending") r.status = "replaced";
  const request: BudgetRequest = {
    id: `budget-${budgetRequests.length + 1}`,
    errandId,
    status: "pending",
    requestedCentavos: goodsCentavos,
    budgetCentavos: errand.estimatedGoodsCentavos,
    serviceFeeCentavos: errand.serviceFeeCentavos ?? 0,
    note: note?.trim() || null,
    createdAt: new Date().toISOString(),
    decidedAt: null,
  };
  budgetRequests.push(request);
  return { request };
}

export async function answerBudget(requestId: string, approve: boolean): Promise<{ request?: BudgetRequest; error?: string }> {
  await protoDelay(400);
  const request = budgetRequests.find((r) => r.id === requestId);
  if (!request || request.status !== "pending") return { error: "This request was already answered." };
  request.status = approve ? "approved" : "declined";
  request.decidedAt = new Date().toISOString();
  return { request: { ...request } };
}

/** F5.2 — the rider gives the job back; the customer picks again. */
export async function releaseErrand(errandId: string): Promise<{ error?: string }> {
  await protoDelay(500);
  update(errandId, { status: ErrandStatus.AwaitingRider, confirmExpiresAt: null });
  return {};
}

export async function advanceErrand(errandId: string, toStatus: ErrandStatus): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(500);
  if (toStatus === ErrandStatus.Delivered) return { error: "Settle the cash at the door to complete delivery." };
  return { errand: update(errandId, { status: toStatus }) };
}

/** F1.2 — the customer's name and track record (`rider_errand_customer`), sample data. */
export async function fetchErrandCustomer(errandId: string): Promise<ErrandCustomer | null> {
  await protoDelay(200);
  const errand = store.errands.get(errandId);
  return errand ? sampleErrandCustomer(errand.goodsCapCentavos) : null;
}

export async function submitErrandReceipt(input: {
  errandId: string;
  goodsTotalCentavos: number;
  confirmOverCap?: boolean;
}): Promise<{ errand?: { id: string; status: ErrandStatus }; error?: string; kind?: RiderErrorKind }> {
  await protoDelay(900);
  if (!(input.goodsTotalCentavos > 0)) return { error: "Enter the total printed on the receipt." };
  // Same refusal as rider_submit_receipt.
  const cap = store.errands.get(input.errandId)?.goodsCapCentavos ?? null;
  if (isOverGoodsCap(input.goodsTotalCentavos, cap) && !input.confirmOverCap) {
    return { error: "This receipt is over the new customer's limit. Confirm it to continue.", kind: "over_limit" };
  }
  store.receipts.set(input.errandId, {
    id: nextId("receipt"),
    errandId: input.errandId,
    storagePath: "prototype/receipt.jpg",
    mimeType: "image/jpeg",
    goodsTotalCentavos: input.goodsTotalCentavos,
    createdAt: nowIso(),
  });
  const next = update(input.errandId, { status: ErrandStatus.InTransit });
  return next ? { errand: { id: next.id, status: next.status } } : { error: "That job no longer exists." };
}

export async function settleErrand(input: {
  errandId: string;
  cashCollectedCentavos: number;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(700);
  const errand = store.errands.get(input.errandId);
  if (!errand) return { error: "That job no longer exists." };
  if (!store.dropoffProofs.has(errand.id)) return { error: "Take the drop-off photo before you collect payment." };
  if (needsCode(errand.id) && !doorOf(errand.id).checked) return { error: "Enter the customer's handoff code first." };
  return settleInPrototype(errand, input.cashCollectedCentavos);
}

function settleInPrototype(errand: ErrandRow, cashCollectedCentavos: number): { errand?: ErrandRow; error?: string } {
  const due = doorSettlementDueCentavos({
    goodsCentavos: doorGoodsCentavos({
      kind: errand.kind,
      settlementMode: errand.settlementMode,
      goodsCentavos: store.receipts.get(errand.id)?.goodsTotalCentavos ?? 0,
    }),
    deliveryFeeCentavos: errand.deliveryFeeCentavos,
    serviceFeeCentavos: errand.serviceFeeCentavos,
  });
  if (cashCollectedCentavos < due) return { error: `Collect at least ${peso(due)} before completing.` };
  store.settlements.unshift({
    errandId: errand.id,
    kind: errand.kind,
    description: errand.description,
    dropoffLandmark: errand.dropoffLandmark,
    deliveryFeeCentavos: errand.deliveryFeeCentavos,
    serviceFeeCentavos: errand.serviceFeeCentavos,
    tipCentavos: 0,
    commissionCentavos: commissionOnDeliveryCentavos(errand.deliveryFeeCentavos),
    createdAt: nowIso(),
  });
  return { errand: update(errand.id, { status: ErrandStatus.Delivered }) };
}

/* Earnings (F6.4) */

export async function fetchSettlements(): Promise<PastJob[]> {
  await protoDelay(200);
  return [...store.settlements];
}

export async function fetchPastJobs(before?: string): Promise<PastJob[]> {
  await protoDelay(300);
  return store.settlements.filter((row) => !before || row.createdAt < before).slice(0, 20);
}

/* Proof of delivery + wrong pin (ADR-031) */

export async function submitDropoffProof(
  errandId: string,
): Promise<{ proof?: { storagePath: string; createdAt: string }; error?: string }> {
  await protoDelay(700);
  const errand = store.errands.get(errandId);
  if (!errand || errand.status !== ErrandStatus.InTransit) return { error: "This errand has already moved on. Pull down to see the latest." };
  const proof = { storagePath: "prototype/dropoff.jpg", createdAt: nowIso() };
  store.dropoffProofs.set(errandId, proof);
  return { proof };
}

export async function fetchDropoffProof(
  errandId: string,
): Promise<{ proof?: { storagePath: string; createdAt: string } | null; error?: string }> {
  await protoDelay(200);
  return { proof: store.dropoffProofs.get(errandId) ?? null };
}

/* At the door (ADR-050/051) */

/** The prototype's code for every errand, so both sides can be tried on one phone. */
export const PROTO_HANDOFF_CODE = "4821";
/** The prototype's ops amount: receipts from ₱250 need the code, so both kinds of drop-off can be tried. */
export const PROTO_HANDOFF_MIN_GOODS_CENTAVOS = 25000;

function needsCode(errandId: string): boolean {
  const errand = store.errands.get(errandId);
  const goods = store.receipts.get(errandId)?.goodsTotalCentavos ?? 0;
  return (
    errand?.kind === RequestKind.Pabili &&
    errand.settlementMode === SettlementMode.RiderFrontsCod &&
    goods >= PROTO_HANDOFF_MIN_GOODS_CENTAVOS
  );
}

function doorOf(errandId: string) {
  let door = store.door.get(errandId);
  if (!door) {
    door = { arrivedAt: null, wrongTries: 0, locked: false, checked: false, flagged: [] };
    store.door.set(errandId, door);
  }
  return door;
}

export async function arriveAtDropoff(errandId: string): Promise<{ arrivedAt: string } | { error: string }> {
  await protoDelay(600);
  const errand = store.errands.get(errandId);
  if (!errand || errand.status !== ErrandStatus.InTransit) return { error: "This errand has already moved on. Pull down to see the latest." };
  const door = doorOf(errandId);
  door.arrivedAt ??= nowIso();
  return { arrivedAt: door.arrivedAt };
}

export async function fetchArrival(errandId: string): Promise<string | null> {
  await protoDelay(100);
  return store.door.get(errandId)?.arrivedAt ?? null;
}

export async function handoffCodeNeeded(errandId: string): Promise<boolean> {
  await protoDelay(100);
  return needsCode(errandId);
}

export async function checkHandoffCode(
  errandId: string,
  code: string,
): Promise<{ ok: boolean; triesLeft: number; locked: boolean } | { error: string }> {
  await protoDelay(500);
  const door = doorOf(errandId);
  if (!door.arrivedAt) return { error: "Tap \"I'm here\" at the drop-off first." };
  if (door.checked) return { ok: true, triesLeft: 5 - door.wrongTries, locked: false };
  if (door.locked) return { ok: false, triesLeft: 0, locked: true };
  if (code === PROTO_HANDOFF_CODE) {
    door.checked = true;
    return { ok: true, triesLeft: 5 - door.wrongTries, locked: false };
  }
  door.wrongTries += 1;
  door.locked = door.wrongTries >= 5;
  return { ok: false, triesLeft: 5 - door.wrongTries, locked: door.locked };
}

function fallbackRefusal(errandId: string): string | null {
  const door = doorOf(errandId);
  if (!door.arrivedAt) return "Tap \"I'm here\" at the drop-off first.";
  // The prototype skips the 5-minute wait, so the fallback can be tried at once.
  return null;
}

export async function settleWithoutCode(input: {
  errandId: string;
  cashCollectedCentavos: number;
  receivedBy: string;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(700);
  const errand = store.errands.get(input.errandId);
  if (!errand) return { error: "That job no longer exists." };
  const refusal = fallbackRefusal(errand.id);
  if (refusal) return { error: refusal };
  if (!store.dropoffProofs.has(errand.id)) return { error: "Take the drop-off photo before you collect payment." };
  const result = settleInPrototype(errand, input.cashCollectedCentavos);
  if (result.errand) doorOf(errand.id).flagged.push("left_with_someone");
  return result;
}

export async function flagHandoffProblem(input: { errandId: string; kind: string }): Promise<{ error?: string }> {
  await protoDelay(600);
  const refusal = fallbackRefusal(input.errandId);
  if (refusal) return { error: refusal };
  if (!store.dropoffProofs.has(input.errandId)) return { error: "Take a photo of the items at the drop-off first." };
  const door = doorOf(input.errandId);
  if (!door.flagged.includes(input.kind)) door.flagged.push(input.kind);
  return {};
}

export async function fetchHandoffCode(errandId: string): Promise<string | null> {
  await protoDelay(100);
  return store.errands.has(errandId) ? PROTO_HANDOFF_CODE : null;
}

export async function proofSignedUrl(): Promise<{ url?: string; error?: string }> {
  await protoDelay(200);
  return { error: "Photos aren't stored in the prototype." };
}

export async function reportWrongPin(errandId: string, pin: string): Promise<{ error?: string }> {
  await protoDelay(500);
  const key = `${errandId}:${pin}`;
  if (store.pinReports.has(key)) return { error: "You already reported this pin. Norte will look into it." };
  store.pinReports.add(key);
  return {};
}

export async function fetchMyPinReports(): Promise<Set<string>> {
  return new Set(store.pinReports);
}

/* Seller-paid proof (Padeliver, F3.4) */

export async function attachSellerProof(
  errandId: string,
  hasScreenshot: boolean,
  note: string,
): Promise<{ proof?: { storagePath: string | null; note: string | null }; error?: string }> {
  await protoDelay(500);
  const proof = { storagePath: hasScreenshot ? "prototype/seller.png" : null, note: note.trim() || null };
  if (!proof.storagePath && !proof.note) return { error: "Add a screenshot or a note." };
  store.sellerProofs.set(errandId, proof);
  return { proof };
}

export async function fetchSellerProof(
  errandId: string,
): Promise<{ proof?: { storagePath: string | null; note: string | null } | null; error?: string }> {
  await protoDelay(200);
  return { proof: store.sellerProofs.get(errandId) ?? null };
}

// ---------------------------------------------------------------------------
// Customer places (ADR-023)
// ---------------------------------------------------------------------------

let protoPlace: CustomerAddress | null = null;

/**
 * The customer's name, privacy consent and saved place outlive a reload when the app plugs in a storage
 * (`setPrototypeStorage`, AsyncStorage on the phone and the web). Without one (tests) they stay in memory.
 * Before this, every reload forgot them, so each sign-in asked for the name and place again.
 */
export type PrototypeStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};
const PROTO_CUSTOMER_KEY = "norte.prototype.customer.v1";
let protoStorage: PrototypeStorage | null = null;
let protoHydrated: Promise<void> | null = null;

export function setPrototypeStorage(storage: PrototypeStorage | null): void {
  protoStorage = storage;
  protoHydrated = null;
}

/** Loads what was saved before the reload; values already set in this run win. */
async function hydrateCustomer(): Promise<void> {
  const storage = protoStorage;
  if (!storage) return;
  protoHydrated ??= (async () => {
    try {
      const raw = await storage.getItem(PROTO_CUSTOMER_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        displayName?: unknown;
        privacyVersion?: unknown;
        place?: CustomerAddress | null;
      };
      if (store.displayName == null && typeof saved.displayName === "string" && saved.displayName) {
        store.displayName = saved.displayName;
      }
      if (protoPrivacyVersion == null && typeof saved.privacyVersion === "string") {
        protoPrivacyVersion = saved.privacyVersion;
      }
      if (protoPlace == null && saved.place && typeof saved.place === "object" && typeof saved.place.id === "string") {
        protoPlace = saved.place;
      }
    } catch {
      // A broken saved value is ignored: the person is just asked again.
    }
  })();
  await protoHydrated;
}

async function persistCustomer(): Promise<void> {
  if (!protoStorage) return;
  const value = JSON.stringify({
    displayName: store.displayName,
    privacyVersion: protoPrivacyVersion,
    place: protoPlace,
  });
  await protoStorage.setItem(PROTO_CUSTOMER_KEY, value).catch(() => undefined);
}

export async function fetchDefaultCustomerAddress(): Promise<CustomerAddress | null> {
  await protoDelay(200);
  await hydrateCustomer();
  return protoPlace;
}

/** Prototype GPS is always the Bogo plaza, so every point is in the zone. */
export async function customerZoneAt(): Promise<string | null> {
  await protoDelay(250);
  return PHASE1_BOGO.zoneSlug;
}

export async function saveCustomerAddress(input: {
  barangay: string;
  landmark: string;
  label: import("@norte/shared").PlaceLabel;
  coords?: { lng: number; lat: number };
}): Promise<{ address?: CustomerAddress; error?: string }> {
  await protoDelay(500);
  await hydrateCustomer();
  protoPlace = {
    id: nextId("place"),
    label: input.label,
    barangay: input.barangay,
    landmark: input.landmark,
    hasPin: !!input.coords,
    location: input.coords ?? null,
  };
  await persistCustomer();
  return { address: protoPlace };
}

// ---------------------------------------------------------------------------
// Customer name and privacy consent (F1.2)
// ---------------------------------------------------------------------------

let protoPrivacyVersion: string | null = null;

export async function fetchOwnCustomerProfile(): Promise<{
  displayName: string;
  privacyVersion: string | null;
  onHold: boolean;
}> {
  await protoDelay(200);
  await hydrateCustomer();
  return { displayName: store.displayName ?? "", privacyVersion: protoPrivacyVersion, onHold: protoCustomerOnHold };
}

/**
 * F1.2 — try the "account on hold" screens (Account → About this build). Mirrors `customer_order_gate`: new errands
 * are refused with the server's sentence. Not saved across reloads; sample accounts start active.
 */
let protoCustomerOnHold = false;
const PROTO_ON_HOLD_ERROR = "Your account is on hold. Contact Norte support.";
export function setPrototypeCustomerOnHold(onHold: boolean): void {
  protoCustomerOnHold = onHold;
}

/** Mirrors customer_complete_profile: null keeps the name; consent is always the current version. */
export async function completeCustomerProfile(input: { displayName: string | null }): Promise<void> {
  await protoDelay();
  await hydrateCustomer();
  if (input.displayName !== null) {
    const checked = validateCustomerName(input.displayName);
    if (!checked.ok) throw new Error(checked.error);
    if (store.identity && checked.name !== store.displayName) {
      throw new Error("Your name is locked to your verified rider account.");
    }
    store.displayName = checked.name;
  }
  protoPrivacyVersion = CUSTOMER_PRIVACY_VERSION;
  await persistCustomer();
}

/* ------------------------------------------------------------------ */
/* Chat (./chat.ts)                                                    */
/* ------------------------------------------------------------------ */

/** The errands one side can have a chat on, newest first. Orders have a simulated rider; jobs a sample customer. */
export function chatErrands(side: AppSide): { errand: ErrandRow; otherName: string | null }[] {
  const all = [...store.errands.values()].reverse();
  if (side === "customer") {
    return all.filter((e) => store.pickedAt.has(e.id)).map((e) => ({ errand: tick(e), otherName: null }));
  }
  return all
    .filter((e) => !store.pickedAt.has(e.id) && e.id.startsWith("job-"))
    .map((errand) => ({ errand, otherName: sampleErrandCustomer(errand.goodsCapCentavos).displayName }));
}

/* ---------- Ratings (F7.3) ---------- */

/** Demo riders' averages (the first two have enough ratings to show one). */
const PROTO_RIDER_RATINGS: Record<string, { average: number; count: number }> = {
  "demo-rider-1": { average: 4.86, count: 23 },
  "demo-rider-2": { average: 4.5, count: 6 },
  "demo-rider-3": { average: 5, count: 2 },
};

function protoDeliveredAt(errandId: string): number | null {
  const errand = store.errands.get(errandId);
  const picked = store.pickedAt.get(errandId);
  if (!errand || picked == null || tick(errand).status !== ErrandStatus.Delivered) return null;
  return picked + (CUSTOMER_TIMELINE[CUSTOMER_TIMELINE.length - 1]?.at ?? 0);
}

export async function fetchErrandRatingStates(
  errandIds: string[],
): Promise<{ states?: { errandId: string; canRate: boolean; rateBy: string | null; myStars: number | null }[]; error?: string }> {
  await protoDelay(200);
  return {
    states: errandIds
      .filter((id) => store.errands.has(id))
      .map((id) => {
        const deliveredAt = protoDeliveredAt(id);
        const rateBy = deliveredAt == null ? null : new Date(deliveredAt + 7 * 24 * 3600_000).toISOString();
        const myStars = store.ratings.get(id) ?? null;
        return { errandId: id, canRate: deliveredAt != null && myStars == null, rateBy, myStars };
      }),
  };
}

export async function rateErrand(input: {
  errandId: string;
  stars: number;
  tags: string[];
  comment: string | null;
}): Promise<{ stars?: number; error?: string }> {
  await protoDelay(500);
  if (protoDeliveredAt(input.errandId) == null) return { error: "only delivered errands can be rated" };
  if (store.ratings.has(input.errandId)) return { error: "already rated" };
  store.ratings.set(input.errandId, input.stars);
  return { stars: input.stars };
}

// F7.4 problem reports: kept in memory; "ops" never closes one in the prototype.
const protoProblemReports = new Map<string, ProblemReport>();

export async function fetchProblemReportState(errandId: string, status: string): Promise<ProblemReportState | null> {
  await protoDelay(200);
  if (!store.errands.has(errandId)) return null;
  const delivered = protoDeliveredAt(errandId);
  const deliveredAt = delivered == null ? null : new Date(delivered).toISOString();
  const report = protoProblemReports.get(errandId) ?? null;
  return {
    errandId,
    report,
    reportBy: problemReportDeadline(deliveredAt)?.toISOString() ?? null,
    canReport: canReportProblem({ status, deliveredAt, hasReport: report != null }),
  };
}

export async function uploadProblemPhoto(path: string): Promise<{ path?: string; error?: string }> {
  await protoDelay(300);
  return { path };
}

export async function deleteProblemPhoto(_path: string): Promise<void> {
  await protoDelay(100);
}

export async function reportProblem(input: {
  errandId: string;
  kind: ProblemKind;
  note: string;
  claimedCentavos: number | null;
  photoPaths: string[];
}): Promise<{ report?: ProblemReport; error?: string }> {
  await protoDelay(500);
  if (protoDeliveredAt(input.errandId) == null) return { error: "You can report a problem once your errand is delivered." };
  const existing = protoProblemReports.get(input.errandId);
  if (existing) return { error: "You already reported a problem with this errand." };
  const report: ProblemReport = {
    id: nextId("problem"),
    kind: input.kind,
    note: input.note,
    claimedCentavos: input.claimedCentavos,
    status: "open",
    outcome: null,
    refundedCentavos: null,
    resolutionNote: null,
    createdAt: nowIso(),
    resolvedAt: null,
  };
  protoProblemReports.set(input.errandId, report);
  return { report };
}

export async function fetchRiderRatingSummaries(
  riderIds: string[],
): Promise<{ summaries?: { riderId: string; average: number; count: number }[]; error?: string }> {
  await protoDelay(150);
  return {
    summaries: riderIds.flatMap((riderId) => {
      const r = PROTO_RIDER_RATINGS[riderId];
      return r && r.count >= 5 ? [{ riderId, average: r.average, count: r.count }] : [];
    }),
  };
}

/* ---------- Suki riders (F9.5) ---------- */

/** Demo riders as a customer who has had them sees them: verified short name, errands before this session. */
const PROTO_SUKI_RIDERS: Record<string, { shortName: string; vehicleTier: number; pastErrands: number; availability: "available" | "busy" | "offline" }> = {
  "demo-rider-1": { shortName: "Juan D.", vehicleTier: 2, pastErrands: 2, availability: "available" },
  "demo-rider-2": { shortName: "Ana R.", vehicleTier: 1, pastErrands: 5, availability: "available" },
  "demo-rider-3": { shortName: "Mark T.", vehicleTier: 4, pastErrands: 0, availability: "busy" },
};

function protoErrandsTogether(riderId: string): number {
  let delivered = 0;
  for (const e of store.errands.values()) {
    if (e.riderId === riderId && tick(e).status === ErrandStatus.Delivered) delivered++;
  }
  return (PROTO_SUKI_RIDERS[riderId]?.pastErrands ?? 0) + delivered;
}

function protoHadRider(riderId: string): boolean {
  if ((PROTO_SUKI_RIDERS[riderId]?.pastErrands ?? 0) > 0) return true;
  for (const e of store.errands.values()) if (e.riderId === riderId) return true;
  return false;
}

export async function fetchMySukis(): Promise<{
  sukis?: { riderId: string; shortName: string; vehicleTier: number; errandsTogether: number; availability: "available" | "busy" | "offline"; createdAt: string }[];
  error?: string;
}> {
  await protoDelay(250);
  return {
    sukis: [...store.sukis.entries()].flatMap(([riderId, s]) => {
      const r = PROTO_SUKI_RIDERS[riderId];
      return r
        ? [{ riderId, shortName: r.shortName, vehicleTier: r.vehicleTier, errandsTogether: protoErrandsTogether(riderId), availability: r.availability, createdAt: s.createdAt }]
        : [];
    }),
  };
}

export async function fetchSukiStates(riderIds: string[]): Promise<{
  states?: { riderId: string; shortName: string; errandsTogether: number; isSuki: boolean; canAdd: boolean }[];
}> {
  await protoDelay(200);
  return {
    states: riderIds.flatMap((riderId) => {
      const r = PROTO_SUKI_RIDERS[riderId];
      if (!r || !protoHadRider(riderId)) return [];
      const together = protoErrandsTogether(riderId);
      const isSuki = store.sukis.has(riderId);
      return [{ riderId, shortName: r.shortName, errandsTogether: together, isSuki, canAdd: !isSuki && together >= 3 }];
    }),
  };
}

export async function setSuki(riderId: string, on: boolean): Promise<{ isSuki?: boolean; error?: string }> {
  await protoDelay(400);
  if (!on) {
    store.sukis.delete(riderId);
    return { isSuki: false };
  }
  if (store.sukis.has(riderId)) return { isSuki: true };
  if (protoErrandsTogether(riderId) < 3) return { error: "suki needs 3 errands together" };
  if (store.sukis.size >= 10) return { error: "suki list is full" };
  store.sukis.set(riderId, { createdAt: new Date().toISOString() });
  return { isSuki: true };
}

/* ------------------------------------------------------------------ */
/* Item photos (F2.1)                                                  */
/* ------------------------------------------------------------------ */

export async function uploadItemPhoto(path: string): Promise<{ path?: string; error?: string }> {
  await protoDelay(600);
  store.itemUploads.add(path);
  return { path };
}

export async function deleteItemPhoto(path: string): Promise<void> {
  await protoDelay(100);
  if (![...store.itemPhotos.values()].some((paths) => paths.includes(path))) store.itemUploads.delete(path);
}

export async function attachItemPhotos(errandId: string, paths: string[]): Promise<{ error?: string }> {
  await protoDelay(300);
  if (paths.length < 1 || paths.length > PHASE1_BOGO.itemPhotosMax) return { error: "Add 1 to 3 photos." };
  if (paths.some((p) => !store.itemUploads.has(p))) return { error: "A photo didn't upload. Please add it again." };
  store.itemPhotos.set(errandId, [...paths]);
  return {};
}

export async function fetchItemPhotos(errandId: string): Promise<{ paths?: string[]; error?: string }> {
  await protoDelay(150);
  return { paths: store.itemPhotos.get(errandId) ?? [] };
}

/** The prototype stores no files: each photo shows as a numbered placeholder picture. */
export function itemPhotoPlaceholder(label: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="#E8ECF6"/>` +
    `<text x="120" y="128" font-family="sans-serif" font-size="22" text-anchor="middle" fill="#4A5578">${label}</text></svg>`;
  // Base64: React Native Web encodes a percent-encoded data address a second time, which breaks it.
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

// --- Customer vouchers (F9.1) -------------------------------------------------------------------------------
// shortcut: the prototype previews a voucher on the fee but never reserves or spends it; the real lifecycle is SQL.
const protoVouchers: MyVoucher[] = [];
let protoWelcomeClaimed = false;

function protoVoucherPreview(feeCentavos: number): { discountCentavos: number; voucherKind: VoucherKind | null } {
  const usable = protoVouchers
    .filter((v) => v.status === "issued")
    .map((v) => ({ id: v.id, kind: v.kind, faceCentavos: v.faceCentavos, percentOff: v.percentOff ?? undefined, expiresAt: v.expiresAt }));
  const best = pickBestVoucher(usable, feeCentavos, new Date());
  if (!best) return { discountCentavos: 0, voucherKind: null };
  return { discountCentavos: discountCentavos(feeCentavos, best.faceCentavos, best.percentOff), voucherKind: best.kind };
}

function protoIssue(kind: VoucherKind, faceCentavos: number, days: number, percentOff: number | null = null, id = nextId("voucher")) {
  protoVouchers.unshift({
    id,
    kind,
    status: "issued",
    faceCentavos,
    percentOff,
    appliedCentavos: null,
    expiresAt: new Date(Date.now() + days * 86_400_000).toISOString(),
    errandId: null,
  });
}

export async function fetchMyVouchers(): Promise<{ vouchers?: MyVoucher[]; error?: string }> {
  await protoDelay();
  return { vouchers: protoVouchers.map((v) => ({ ...v })) };
}

export async function claimWelcome(): Promise<number> {
  await protoDelay();
  if (protoWelcomeClaimed) return 0;
  protoWelcomeClaimed = true;
  const r = PHASE1_BOGO.rewards;
  for (let i = 0; i < r.welcomeCount; i++) protoIssue("welcome", r.welcomeFaceCentavos, r.welcomeDays);
  return r.welcomeCount;
}

/** Prototype codes: PASKO50 (50% off, up to ₱60) and BOGO15 (₱15 off). */
export async function applyPromoCode(code: string): Promise<{ error?: string }> {
  await protoDelay();
  const c = normalizePromoCode(code);
  const codes: Record<string, { face: number; pct: number | null }> = {
    PASKO50: { face: 6000, pct: 50 },
    BOGO15: { face: 1500, pct: null },
  };
  const found = codes[c];
  if (!found) return { error: "That code doesn't work" };
  if (protoVouchers.some((v) => v.kind === "promo_code" && v.id.endsWith(`-${c}`))) {
    return { error: "You already used this code" };
  }
  protoIssue("promo_code", found.face, 14, found.pct, `${nextId("voucher")}-${c}`);
  return {};
}

/**
 * Account deletion, faked (F1.15): nothing is stored, so it always succeeds; the app then signs out as it would.
 * The real refusals (open order, job, case, credit, top-up) come from account_delete and are tested there.
 */
export async function deleteAccount(): Promise<DeleteAccountResult> {
  await protoDelay();
  return { status: "deleted" };
}

/**
 * F5.3 — the customer's rider on the map: a made-up rider riding from near the store to the drop-off over two
 * minutes, only in the steps the server would answer (`customer_rider_position`).
 */
export async function fetchRiderPosition(
  errandId: string,
): Promise<{ fix?: { lng: number; lat: number; ageSeconds: number } | null; error?: string }> {
  await protoDelay(300);
  const stored = store.errands.get(errandId);
  if (!stored) return { fix: null };
  const errand = tick(stored);
  if (!isRiderTrackable(errand.kind, errand.status)) return { fix: null };
  const to = errand.dropoffPoint;
  if (!to) return { fix: null };
  const from = errand.pickupPoint ?? { lng: to.lng - 0.006, lat: to.lat - 0.004 };
  const k = ((Date.now() / 1000) % 120) / 120;
  return { fix: { lng: from.lng + (to.lng - from.lng) * k, lat: from.lat + (to.lat - from.lat) * k, ageSeconds: 3 } };
}

// ── F2.7 store directory (prototype) ───────────────────────────────────────
// Sample stores around Bogo City, in the live shape: no ratings, prices or menus (merchants are Phase 2).
type ProtoStore = import("@/lib/stores").DirectoryStore;
const protoStores: ProtoStore[] = [
  { id: "ps-fresh-mart", name: "Bogo Fresh Mart", category: "grocery", location: { lng: 124.0061, lat: 11.0512 }, note: "Across the plaza", hours: "7 AM – 9 PM", status: "listed" },
  { id: "ps-plaza-pharmacy", name: "Plaza Pharmacy", category: "pharmacy", location: { lng: 124.0049, lat: 11.0521 }, note: "Near Bogo Plaza", hours: "8 AM – 8 PM", status: "listed" },
  { id: "ps-lola-lechon", name: "Lola Nena's Lechon House", category: "food", location: { lng: 124.0093, lat: 11.0478 }, note: "Brgy. Cogon, by the chapel", hours: "10 AM – 7 PM", status: "listed" },
  { id: "ps-cogon-market", name: "Cogon Public Market", category: "palengke", location: { lng: 124.0081, lat: 11.0469 }, note: "Wet market, side entrance", hours: "5 AM – 6 PM", status: "listed" },
  { id: "ps-hardware", name: "Bogo Hardware & Gen. Merchandise", category: "other", location: { lng: 124.0037, lat: 11.0533 }, note: null, hours: null, status: "listed" },
];
const protoRecentStoreIds: string[] = ["ps-fresh-mart"];

export async function fetchStores(): Promise<ProtoStore[]> {
  await protoDelay();
  return [...protoStores].sort((a, b) => a.name.localeCompare(b.name));
}

export async function fetchRecentStoreIds(): Promise<string[]> {
  await protoDelay();
  return [...protoRecentStoreIds];
}

export async function fetchPopularStoreIds(): Promise<string[]> {
  await protoDelay();
  return ["ps-cogon-market", "ps-fresh-mart"];
}

export async function addStore(input: {
  name: string;
  category: ProtoStore["category"];
  pin: LatLng;
  note: string | null;
}): Promise<{ store?: ProtoStore; error?: string }> {
  await protoDelay();
  const added: ProtoStore = {
    id: nextId("ps"),
    name: input.name.trim(),
    category: input.category,
    location: input.pin,
    note: input.note,
    hours: null,
    status: "pending",
  };
  protoStores.push(added);
  return { store: added };
}

// ── F4.1 Pasakay ride permits (prototype) ──────────────────────────────────
// The same refusals as rider_apply_ride_type and ride_permit_record_upload, so the screen can be tried offline.
type ProtoRidePermits = typeof import("@/lib/ride-permits");
type RideProfile = import("@/lib/ride-permits").RideProfile;
type RidePermitRow = import("@/lib/ride-permits").RidePermitRow;
const protoRideProfiles: RideProfile[] = [];
const protoRidePermits: RidePermitRow[] = [];

export async function fetchFranchiseZones(): Promise<{ id: string; name: string }[]> {
  await protoDelay();
  return [{ id: PROTO_ZONE_ID, name: "Bogo City" }];
}

export async function fetchMyRidePermits(): Promise<{ profiles: RideProfile[]; permits: RidePermitRow[] }> {
  await protoDelay();
  return { profiles: protoRideProfiles.map((p) => ({ ...p })), permits: protoRidePermits.map((p) => ({ ...p })) };
}

export async function applyRideType(
  input: Parameters<ProtoRidePermits["applyRideType"]>[0],
): Promise<{ profile?: RideProfile; error?: string }> {
  await protoDelay();
  if (store.profile?.kycStatus !== KycStatus.Approved) {
    return { error: "Your rider account must be approved before you can apply for passenger rides." };
  }
  const motorcycle = input.rideType === RideType.Motorcycle;
  const zone = motorcycle ? null : input.franchiseZoneId;
  const limit = motorcycle ? 1 : input.passengerLimit;
  if (!motorcycle && zone !== PROTO_ZONE_ID) return { error: "Choose the town that franchised your tricycle." };
  if (!Number.isInteger(limit) || limit < 1 || limit > TRICYCLE_MAX_PASSENGERS) {
    return { error: `A tricycle carries 1 to ${TRICYCLE_MAX_PASSENGERS} passengers.` };
  }
  const now = nowIso();
  const i = protoRideProfiles.findIndex((p) => p.rideType === input.rideType);
  const current = i >= 0 ? protoRideProfiles[i]! : null;
  const next: RideProfile = {
    rideType: input.rideType,
    isUnitOwner: input.isUnitOwner,
    franchiseZoneId: zone,
    passengerLimit: limit,
    appliedAt: current?.appliedAt ?? now,
    updatedAt: now,
  };
  if (!current) {
    protoRideProfiles.push(next);
    return { profile: { ...next } };
  }
  if (current.isUnitOwner === next.isUnitOwner && current.franchiseZoneId === zone && current.passengerLimit === limit) {
    return { profile: { ...current } };
  }
  protoRideProfiles[i] = next;
  // A changed application is reviewed again (a motorcycle ownership flip isn't), as rider_apply_ride_type does.
  if (rideApplicationNeedsReview(input.rideType, current, next)) {
    for (const p of protoRidePermits) {
      if (p.rideType === input.rideType) Object.assign(p, { status: "pending", reviewNote: null, uploadedAt: now });
    }
  }
  return { profile: { ...next } };
}

export async function uploadRidePermit(
  input: Parameters<ProtoRidePermits["uploadRidePermit"]>[0],
): Promise<{ error?: string }> {
  await protoDelay(600);
  const profile = protoRideProfiles.find((p) => p.rideType === input.rideType);
  if (!profile) return { error: `Apply for ${input.rideType} rides before uploading permits.` };
  if (!requiredRidePermitKinds(input.rideType, profile.isUnitOwner).includes(input.kind)) {
    return { error: `That permit isn't needed for ${input.rideType} rides.` };
  }
  if (!input.expiresOn && ridePermitNeedsExpiry(input.kind)) return { error: "Enter the date this permit expires." };
  if (input.expiresOn && input.expiresOn < manilaToday(new Date())) {
    return { error: "This permit has already expired. Upload a current one." };
  }
  const row: RidePermitRow = {
    id: nextId("ride-permit"),
    rideType: input.rideType,
    kind: input.kind,
    status: "pending",
    expiresOn: input.expiresOn,
    reviewNote: null,
    uploadedAt: nowIso(),
  };
  const i = protoRidePermits.findIndex((p) => p.rideType === input.rideType && p.kind === input.kind);
  if (i >= 0) protoRidePermits[i] = row;
  else protoRidePermits.push(row);
  return {};
}
