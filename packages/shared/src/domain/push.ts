/**
 * Push notifications (F5.6 part 2, ADR-032): which events notify whom, and where a tap opens the app.
 *
 * The server decides when a push is queued (database triggers → `push_outbox`, migration
 * `20251211090000_push_notifications.sql`) and the `send-push` Edge Function writes the text. The kinds
 * here must match the `push_outbox.kind` check constraint and the function's message table (both are
 * checked against this list by tests).
 *
 * Keep this file free of imports: the Edge Function's tests load it directly.
 */

export const RIDER_PUSH_KINDS = [
  /** A customer picked this rider; confirm within the window. */
  "job_picked",
  /** The customer or ops cancelled the rider's job. */
  "job_cancelled",
  "topup_approved",
  "topup_rejected",
  "kyc_approved",
  /** Ops sent the registration back for a fix. */
  "kyc_resubmit",
  "kyc_rejected",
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
] as const;

export const PUSH_KINDS = [...RIDER_PUSH_KINDS, ...CUSTOMER_PUSH_KINDS] as const;

export type RiderPushKind = (typeof RIDER_PUSH_KINDS)[number];
export type CustomerPushKind = (typeof CUSTOMER_PUSH_KINDS)[number];
export type PushKind = (typeof PUSH_KINDS)[number];
export type PushAudience = "rider" | "customer";

/** What a push carries besides its text (Expo `data`). */
export type PushData = { kind?: unknown; errandId?: unknown };

export function isPushKind(value: unknown): value is PushKind {
  return typeof value === "string" && (PUSH_KINDS as readonly string[]).includes(value);
}

export function pushAudience(kind: PushKind): PushAudience {
  return (RIDER_PUSH_KINDS as readonly string[]).includes(kind) ? "rider" : "customer";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where tapping a push opens the app, or null to just open it (unknown kind, or a push meant for the
 * other flavor — a phone can carry both apps).
 */
export function pushRoute(data: PushData | null | undefined, flavor: PushAudience): string | null {
  const kind = data?.kind;
  if (!isPushKind(kind) || pushAudience(kind) !== flavor) return null;

  switch (kind) {
    case "job_picked":
    case "job_cancelled":
      return "/(rider)/jobs";
    case "topup_approved":
    case "topup_rejected":
      return "/(rider)/credit";
    case "kyc_approved":
    case "kyc_resubmit":
    case "kyc_rejected":
      return "/(rider)/gate";
    default: {
      const errandId = data?.errandId;
      return typeof errandId === "string" && UUID.test(errandId)
        ? `/request?errand=${errandId}`
        : "/(customer)/(tabs)/activity";
    }
  }
}

/**
 * Whether a push that arrives while the app is open shows as a banner. A rider's pick already buzzes and
 * opens Jobs in the app (F5.6 part 1), so it gets no banner on top; a push for the other app shows nothing.
 */
export function showPushInForeground(data: PushData | null | undefined, flavor: PushAudience): boolean {
  const kind = data?.kind;
  if (!isPushKind(kind) || pushAudience(kind) !== flavor) return false;
  return kind !== "job_picked";
}
