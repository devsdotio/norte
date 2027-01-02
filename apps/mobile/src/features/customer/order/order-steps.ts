import {
  RequestKind,
  SettlementMode,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
  hasItemsToBuy,
  phpToCentavos,
  type LatLng,
} from "@norte/shared";

import { pesoFromCentavos } from "../../shared/money";
import type { DeliveryQuote } from "@/lib/delivery-quote";

/**
 * The Pabili order stepper (spec 2026-12-19-pabili-flow-v3, §1): one question per step, a review at the end.
 * Pure rules, so they're tested without rendering. Padeliver keeps its one-page form for now.
 */
export const ORDER_STEPS = ["Items", "Drop-off", "Store", "Review"] as const;

export type OrderStep = 0 | 1 | 2 | 3;

export const REVIEW_STEP = 3 as const;

/** The screen title for each step. */
export const ORDER_STEP_TITLES: Record<OrderStep, string> = {
  0: "What do you need?",
  1: "Where should we bring it?",
  2: "Which store?",
  3: "Check your order",
};

export type OrderDraft = {
  description: string;
  /** As typed, e.g. "1,250". */
  budget: string;
  dropoffPin: LatLng | null;
  dropoffLandmark: string;
  storeMode: "any" | "pin";
  storePin: LatLng | null;
  /** The customer pays the store: they must know which one. */
  paysStore?: boolean;
  /** Item photos uploaded so far (F2.1): a photo can stand in for the typed list. */
  photoCount?: number;
  /** A photo still uploading, or one that failed: Find a rider waits until it is done or removed. */
  photosPending?: "uploading" | "failed" | null;
};

/** The budget in pesos, or null when it isn't a positive amount. */
export function parseBudgetPhp(budget: string): number | null {
  const php = Number.parseFloat(budget.replace(/,/g, ""));
  return Number.isFinite(php) && php > 0 ? php : null;
}

/** What still stops this step, in the words the customer sees, or null when it's done. */
function ownIssue(step: Exclude<OrderStep, 3>, d: OrderDraft): string | null {
  switch (step) {
    case 0:
      if (!hasItemsToBuy(d.description, d.photoCount ?? 0)) {
        return "Tell us what to buy, at least 3 characters, e.g. \"2 kg rice\".";
      }
      if (parseBudgetPhp(d.budget) == null) {
        return "Add an estimated budget in pesos so we can match a rider who can front it.";
      }
      return null;
    case 1:
      if (!d.dropoffPin) return "Choose where we bring it.";
      if (d.dropoffLandmark.trim() === "") return "Add a drop-off landmark so your rider can find the exact door.";
      return null;
    case 2:
      if (d.paysStore && d.storeMode === "any") return "Choose the store you'll pay, so your rider knows where to pick up.";
      if (d.storeMode === "pin" && !d.storePin) return "Pin the store on the map, or choose \"Rider picks the store\".";
      return null;
  }
}

/** The first step that isn't done yet, or the review when everything is. */
export function firstIncompleteStep(d: OrderDraft): OrderStep {
  for (const step of [0, 1, 2] as const) {
    if (ownIssue(step, d)) return step;
  }
  return REVIEW_STEP;
}

/**
 * What stops Continue on this step. On the review, the issue of the first unfinished step (and which step it is),
 * so the screen can send the customer straight there.
 */
export function orderStepIssue(step: OrderStep, d: OrderDraft): { message: string; step: OrderStep } | null {
  if (step === REVIEW_STEP) {
    const open = firstIncompleteStep(d);
    if (open === REVIEW_STEP) {
      if (d.photosPending === "uploading") return { message: "Your photo is still uploading. One moment, then try again.", step: REVIEW_STEP };
      if (d.photosPending === "failed") {
        return { message: "A photo didn't upload. Tap it to try again, or remove it.", step: 0 };
      }
      return null;
    }
    return { message: ownIssue(open, d) ?? "", step: open };
  }
  const message = ownIssue(step, d);
  return message ? { message, step } : null;
}

/** The field a step's issue is about when it sits low on the page: the error shows there instead of at the top. */
export type OrderField = "budget" | "landmark";

export function orderStepField(step: OrderStep, d: OrderDraft): OrderField | null {
  if (step === 0) return hasItemsToBuy(d.description, d.photoCount ?? 0) && parseBudgetPhp(d.budget) == null ? "budget" : null;
  if (step === 1) return d.dropoffPin && d.dropoffLandmark.trim() === "" ? "landmark" : null;
  return null;
}

/** Where Continue goes: the next step, or straight back to the review after an Edit from it. */
export function stepAfter(step: OrderStep, returnToReview: boolean): OrderStep {
  if (returnToReview || step >= REVIEW_STEP) return REVIEW_STEP;
  return (step + 1) as OrderStep;
}

/** Where Back goes inside the flow, or null on the first step (Back leaves the form). */
export function stepBefore(step: OrderStep): OrderStep | null {
  return step === 0 ? null : ((step - 1) as OrderStep);
}

type QuoteTotal = { feeCentavos: number; discountCentavos: number; serviceFeeCentavos: number };

/**
 * F9.1: Place re-prices a stale quote. If the fresh one costs something else (a voucher went to another order, the
 * fee moved), show it and let the customer tap Place again instead of ordering on a price they never saw.
 */
export function placeNeedsReview(shown: QuoteTotal | null, fresh: QuoteTotal): boolean {
  return (
    shown == null ||
    shown.feeCentavos !== fresh.feeCentavos ||
    shown.discountCentavos !== fresh.discountCentavos ||
    shown.serviceFeeCentavos !== fresh.serviceFeeCentavos
  );
}

/**
 * The amount on the final order button: what is paid at the door, by the server's rule (the budget only when the rider
 * fronts it, plus the quoted fees). "Est." while the receipt can still change it, "from" while the rider's own fee can;
 * a bare amount is final. Undefined before the server prices it.
 */
export function orderButtonAmount(input: {
  kind: RequestKind;
  settlementMode: SettlementMode;
  budgetPhp: number | null;
  quote: Pick<DeliveryQuote, "feeCentavos" | "discountCentavos" | "serviceFeeCentavos" | "fareBasis"> | null;
}): string | undefined {
  const { kind, settlementMode, budgetPhp, quote } = input;
  if (!quote) return undefined;
  const deliveryFeeCentavos = quote.feeCentavos - quote.discountCentavos;
  const fromRider = quote.fareBasis === "rider_store_dropoff";
  if (kind === RequestKind.Pabili && budgetPhp == null) {
    const fee = pesoFromCentavos(deliveryFeeCentavos);
    return fromRider ? `+ from ${fee}` : `+ ${fee} delivery`;
  }
  const goodsCentavos = doorGoodsCentavos({ kind, settlementMode, goodsCentavos: phpToCentavos(budgetPhp ?? 0) });
  const total = pesoFromCentavos(
    doorSettlementDueCentavos({ goodsCentavos, deliveryFeeCentavos, serviceFeeCentavos: quote.serviceFeeCentavos }),
  );
  if (fromRider) return `from ${total}`;
  return goodsCentavos > 0 ? `Est. ${total}` : total;
}
