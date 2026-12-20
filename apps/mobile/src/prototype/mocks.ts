/**
 * Sample data for the UI prototype (app/prototype). Nothing here touches
 * Supabase; the prototype screens fake progress locally with timers.
 */
import { ErrandStatus, PHASE1_BOGO, RequestKind, SettlementMode, phpToCentavos } from "@norte/shared";

import type { ErrandReceiptRow } from "@/lib/errand-receipts";
import type { ErrandCustomer, ErrandRow, NearbyRider } from "@/lib/errands";

export const SAMPLE_PHONE = "+639171234567";

export function sampleErrand(overrides: Partial<ErrandRow> = {}): ErrandRow {
  return {
    id: "demo-errand-1",
    kind: RequestKind.Pabili,
    status: ErrandStatus.AwaitingRider,
    settlementMode: SettlementMode.RiderFrontsCod,
    estimatedGoodsCentavos: 85_000,
    deliveryFeeCentavos: 5_500,
    serviceFeeCentavos: 1_000,
    description: "2 kg rice, 1 dozen eggs, 1 L cooking oil",
    dropoffLandmark: "Blue gate beside Bogo Plaza, Poblacion",
    pickupHint: "Gaisano Bogo grocery",
    confirmExpiresAt: null,
    fareBasis: "store_to_dropoff",
    distanceMeters: 1_420,
    pickupPoint: { lng: 124.0081, lat: 11.0498 },
    dropoffPoint: { lng: 124.0045, lat: 11.0505 },
    goodsCapCentavos: null,
    ...overrides,
  };
}

/** Pilot default new-customer cap, standing in for `payment_settings`. */
const SAMPLE_NEW_CUSTOMER_CAP = phpToCentavos(PHASE1_BOGO.newCustomerGoodsCapPhp);

/** F1.2 — who the rider delivers to: a new customer on a capped errand, a regular otherwise. */
export function sampleErrandCustomer(goodsCapCentavos: number | null): ErrandCustomer {
  return goodsCapCentavos != null
    ? { displayName: "Liza Ramos", record: { deliveredCount: 0, atFaultCancelCount: 1, wrongPinReports: 0 } }
    : // A regular who saved the prototype rider as suki (F9.5).
      { displayName: "Mark Dela Cruz", record: { deliveredCount: 12, atFaultCancelCount: 0, wrongPinReports: 0 }, isSuki: true };
}

export const SAMPLE_RIDERS: NearbyRider[] = [
  { riderId: "demo-rider-1", vehicleTier: 2, distanceMeters: 420, availableFloatCentavos: 150_000, ratingAverage: 4.86, ratingCount: 23, snapLng: 124.00675, snapLat: 11.0525 },
  { riderId: "demo-rider-2", vehicleTier: 1, distanceMeters: 780, availableFloatCentavos: 50_000, ratingAverage: 4.5, ratingCount: 6, snapLng: 124.00225, snapLat: 11.04775 },
  { riderId: "demo-rider-3", vehicleTier: 4, distanceMeters: 1_650, availableFloatCentavos: 500_000, snapLng: 124.009, snapLat: 11.04775 },
];

export const SAMPLE_RECEIPT: ErrandReceiptRow = {
  id: "demo-receipt-1",
  errandId: "demo-errand-1",
  storagePath: "demo/receipt.jpg",
  mimeType: "image/jpeg",
  goodsTotalCentavos: 81_250,
  createdAt: new Date().toISOString(),
};

/** Incoming jobs with live 5-minute confirm windows. */
export function sampleIncomingJobs(nowMs: number): ErrandRow[] {
  return [
    sampleErrand({
      id: "demo-job-1",
      status: ErrandStatus.AwaitingConfirm,
      description: "Paracetamol 500 mg ×10 and a bottle of vitamin C",
      dropoffLandmark: "Green house near Bogo Central School",
      pickupHint: "Mercury Drug, Bogo",
      // A new customer's errand: the budget fits under the cap recorded on it.
      estimatedGoodsCentavos: 28_000,
      goodsCapCentavos: SAMPLE_NEW_CUSTOMER_CAP,
      confirmExpiresAt: new Date(nowMs + 4 * 60_000 + 32_000).toISOString(),
    }),
    sampleErrand({
      id: "demo-job-2",
      status: ErrandStatus.AwaitingConfirm,
      description: "Lechon manok, 2 cups rice, 1.5 L softdrinks",
      dropoffLandmark: "Sto. Niño Chapel, Brgy. Cogon",
      pickupHint: null,
      pickupPoint: null,
      distanceMeters: null,
      dropoffPoint: { lng: 124.0112, lat: 11.0589 },
      estimatedGoodsCentavos: 48_000,
      confirmExpiresAt: new Date(nowMs + 2 * 60_000 + 5_000).toISOString(),
    }),
  ];
}

/** Customer-side progress the prototype walks through after a rider confirms. */
export const CUSTOMER_FLOW: ErrandStatus[] = [
  ErrandStatus.AwaitingConfirm,
  ErrandStatus.Confirmed,
  ErrandStatus.Purchasing,
  ErrandStatus.InTransit,
  ErrandStatus.Delivered,
];
