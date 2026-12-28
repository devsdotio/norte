/**
 * Push notifications (F5.6 part 2, ADR-032): which events notify whom, and where a tap opens the app.
 *
 * The server decides when a push is queued (database triggers → `push_outbox`, migrations
 * `20251211090000_push_notifications.sql`, `20251212090000_errand_chat.sql`, `20251218090000_goods_budget_requests.sql`,
 * `20251228090000_handoff_code_and_arrival.sql`) and the `send-push` Edge Function writes the text. The kinds
 * here must match the `push_outbox.kind` check constraint and the function's message table (both are
 * checked against this list by tests).
 *
 * Keep this file free of runtime imports (type-only imports are fine): the Edge Function's tests load it directly.
 */

import type { AppSide } from "./app-side.ts";

export const RIDER_PUSH_KINDS = [
  /** A customer picked this rider; confirm within the window. */
  "job_picked",
  /** F2.8 Fastest rider: a nearby customer's job is offered to this rider; first to accept wins. */
  "job_offer",
  /** The customer or ops cancelled the rider's job. */
  "job_cancelled",
  "topup_approved",
  "topup_rejected",
  "kyc_approved",
  /** Ops sent the registration back for a fix. */
  "kyc_resubmit",
  "kyc_rejected",
  /** F6.5: the customer (or ops) answered the rider's request for a bigger budget. */
  "budget_answer",
] as const;

export const CUSTOMER_PUSH_KINDS = [
  "rider_accepted",
  /** The picked rider declined or didn't answer in time: pick another. */
  "rider_unavailable",
  /** Pabili: the rider is buying. */
  "shopping",
  /** Padeliver: the rider is picking up. */
  "picking_up",
  "on_the_way",
  "delivered",
  /** Cancelled by the rider or ops (never pushed to the person who cancelled). */
  "errand_cancelled",
  /** F6.5: the rider asks to spend more than the budget. Never carries the amounts. */
  "budget_request",
  /** ADR-051: the rider tapped "I'm here" at the drop-off. Never carries the handoff code. */
  "rider_arrived",
  /** F7.4: ops closed the customer's problem report on a delivered errand. */
  "problem_resolved",
] as const;

/** Sent to either side; the push itself says which (`data.side`). */
export const EITHER_SIDE_PUSH_KINDS = [
  /** A chat message during an errand (F5.5). Never carries the text. */
  "message",
] as const;

export const PUSH_KINDS = [...RIDER_PUSH_KINDS, ...CUSTOMER_PUSH_KINDS, ...EITHER_SIDE_PUSH_KINDS] as const;

export type RiderPushKind = (typeof RIDER_PUSH_KINDS)[number];
export type CustomerPushKind = (typeof CUSTOMER_PUSH_KINDS)[number];
export type PushKind = (typeof PUSH_KINDS)[number];
export type PushAudience = AppSide;

/** What a push carries besides its text (Expo `data`). */
export type PushData = { kind?: unknown; errandId?: unknown; side?: unknown };

export function isPushKind(value: unknown): value is PushKind {
  return typeof value === "string" && (PUSH_KINDS as readonly string[]).includes(value);
}

/** The side a push is for. Null only for an either-side kind whose push doesn't say. */
export function pushAudience(kind: PushKind, side?: unknown): PushAudience | null {
  if ((EITHER_SIDE_PUSH_KINDS as readonly string[]).includes(kind)) {
    return side === "rider" || side === "customer" ? side : null;
  }
  return (RIDER_PUSH_KINDS as readonly string[]).includes(kind) ? "rider" : "customer";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where tapping a push opens the app on the given side, or null to just open it (unknown kind, or a push
 * for the other side).
 */
export function pushRoute(data: PushData | null | undefined, side: AppSide): string | null {
  const kind = data?.kind;
  if (!isPushKind(kind) || pushAudience(kind, data?.side) !== side) return null;
  const errandId = typeof data?.errandId === "string" && UUID.test(data.errandId) ? data.errandId : null;

  switch (kind) {
    case "job_picked":
    case "job_offer":
    case "job_cancelled":
    case "budget_answer":
      return "/(rider)/(tabs)/jobs";
    case "topup_approved":
    case "topup_rejected":
      return "/(rider)/credit";
    case "kyc_approved":
    case "kyc_resubmit":
    case "kyc_rejected":
      return "/(rider)/gate";
    case "message":
      if (side === "rider") return errandId ? `/job-chat?errand=${errandId}` : "/(rider)/(tabs)/rider-messages";
      return errandId ? `/chat?errand=${errandId}` : "/(customer)/(tabs)/messages";
    default:
      return errandId ? `/request?errand=${errandId}` : "/(customer)/(tabs)/activity";
  }
}

/**
 * Which side a tapped push opens and where (F1.13: one app). A rider push is ignored for an account with no
 * rider row. Null = just open the app.
 */
export function pushTarget(
  data: PushData | null | undefined,
  canRide: boolean,
): { side: AppSide; route: string } | null {
  const kind = data?.kind;
  if (!isPushKind(kind)) return null;
  const side = pushAudience(kind, data?.side);
  if (side === null || (side === "rider" && !canRide)) return null;
  const route = pushRoute(data, side);
  return route === null ? null : { side, route };
}

/**
 * Whether a push that arrives while the app is open shows as a banner. A rider's pick already buzzes and
 * opens Jobs in the app (F5.6 part 1), so on the rider side it gets no banner on top; everything else shows,
 * on either side, since one phone can be on either side when a push for the other arrives. A message for the chat on
 * screen (`openChatErrandId`) is already being read there.
 */
export function showPushInForeground(
  data: PushData | null | undefined,
  side: AppSide,
  openChatErrandId: string | null = null,
): boolean {
  const kind = data?.kind;
  if (!isPushKind(kind)) return false;
  if (kind === "message") return openChatErrandId === null || data?.errandId !== openChatErrandId;
  return !((kind === "job_picked" || kind === "job_offer") && side === "rider");
}
