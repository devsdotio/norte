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
  ErrandStatus,
  KYC_CONSENT_VERSION,
  KycDocumentReviewStatus,
  KycEventType,
  KycStatus,
  PHASE1_BOGO,
  RequestKind,
  canEditKyc,
  doorSettlementDueCentavos,
  isLicenseExpired,
  missingSubmitKycKinds,
  missingVehicleFields,
  tierCapForVehicle,
  validateRiderIdentity,
  type KycDocumentKind,
  type RiderIdentityInput,
  type SettlementMode,
  type VehicleTier,
} from "@norte/shared";

import type { ErrandReceiptRow } from "@/lib/errand-receipts";
import type { ErrandRow, NearbyRider, PabiliCategory } from "@/lib/errands";
import type { RiderKycDocumentRow } from "@/lib/kyc-upload";
import type { RiderPresenceRow } from "@/lib/rider-presence";
import type { RiderProfileRow } from "@/lib/rider-profile";
import type { RiderKycEvent } from "@/lib/rider-events";
import type { RiderVehicleDetails } from "@/lib/rider-vehicle";

import { protoDelay } from "./mode";
import { SAMPLE_RIDERS, sampleIncomingJobs } from "./mocks";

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
  incomingSeeded: boolean;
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
  incomingSeeded: false,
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

export async function createPabiliErrand(input: {
  description: string;
  category: PabiliCategory;
  estimatedGoodsCentavos: number;
  dropoffLandmark: string;
  pickupHint?: string;
  settlementMode: SettlementMode;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(700);
  const errand: ErrandRow = {
    id: nextId("errand"),
    kind: RequestKind.Pabili,
    status: ErrandStatus.AwaitingRider,
    settlementMode: input.settlementMode,
    estimatedGoodsCentavos: input.estimatedGoodsCentavos,
    deliveryFeeCentavos: PHASE1_BOGO.deliveryFeeBasePhp * 100,
    description: input.description,
    dropoffLandmark: input.dropoffLandmark,
    pickupHint: input.pickupHint ?? null,
    confirmExpiresAt: null,
  };
  store.errands.set(errand.id, errand);
  return { errand };
}

export async function matchNearbyRiders(input: {
  estimatedGoodsCentavos: number;
}): Promise<{ riders?: NearbyRider[]; error?: string }> {
  await protoDelay(1_200);
  // Same rule as the server: only riders who can front the budget.
  return { riders: SAMPLE_RIDERS.filter((r) => r.availableFloatCentavos >= input.estimatedGoodsCentavos) };
}

export async function selectRider(errandId: string): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(700);
  const errand = store.errands.get(errandId);
  if (!errand) return { error: "That request no longer exists." };
  store.pickedAt.set(errandId, Date.now());
  const next = {
    ...errand,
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

export async function advanceErrand(errandId: string, toStatus: ErrandStatus): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(500);
  if (toStatus === ErrandStatus.Delivered) return { error: "Settle the cash at the door to complete delivery." };
  return { errand: update(errandId, { status: toStatus }) };
}

export async function submitErrandReceipt(input: {
  errandId: string;
  goodsTotalCentavos: number;
}): Promise<{ errand?: { id: string; status: ErrandStatus }; error?: string }> {
  await protoDelay(900);
  if (!(input.goodsTotalCentavos > 0)) return { error: "Enter the total printed on the receipt." };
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
  tipCentavos: number;
}): Promise<{ errand?: ErrandRow; error?: string }> {
  await protoDelay(700);
  const errand = store.errands.get(input.errandId);
  if (!errand) return { error: "That job no longer exists." };
  const due = doorSettlementDueCentavos({
    goodsCentavos: store.receipts.get(errand.id)?.goodsTotalCentavos ?? 0,
    deliveryFeeCentavos: errand.deliveryFeeCentavos,
    tipCentavos: input.tipCentavos,
  });
  if (input.cashCollectedCentavos < due) return { error: `Collect at least ${peso(due)} before completing.` };
  return { errand: update(errand.id, { status: ErrandStatus.Delivered }) };
}

// ---------------------------------------------------------------------------
// Customer places (ADR-023)
// ---------------------------------------------------------------------------

let protoPlace: import("@/lib/customer-address").CustomerAddress | null = null;

export async function fetchDefaultCustomerAddress(): Promise<
  import("@/lib/customer-address").CustomerAddress | null
> {
  await protoDelay(200);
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
}): Promise<{ address?: import("@/lib/customer-address").CustomerAddress; error?: string }> {
  await protoDelay(500);
  protoPlace = {
    id: nextId("place"),
    label: input.label,
    barangay: input.barangay,
    landmark: input.landmark,
    hasPin: !!input.coords,
  };
  return { address: protoPlace };
}
