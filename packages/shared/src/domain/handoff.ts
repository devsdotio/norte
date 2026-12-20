/**
 * At the door (ADR-050 handoff code, ADR-051 "I'm here"; spec 2026-12-19-pabili-flow-v3-design.md §4.5–§4.6).
 *
 * The server decides everything here (`rider_arrive_dropoff`, `rider_check_handoff_code`, `handoff_fallback_check`,
 * migration 20251228090000). These helpers only shape what the apps show and read the server's coded errors.
 */

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { phpToCentavos } from "./money";

export const HANDOFF_CODE_LENGTH = 4;

/** Exactly four digits: what the rider's code boxes accept before asking the server. */
export function isValidHandoffCodeInput(value: string): boolean {
  return /^[0-9]{4}$/.test(value);
}

/** Digits only, at most four: what a code box keeps from typing or a paste. */
export function cleanHandoffCodeInput(value: string): string {
  return value.replace(/[^0-9]/g, "").slice(0, HANDOFF_CODE_LENGTH);
}

/** When "Can't get the code?" opens: `handoffFallbackWaitMinutes` after "I'm here". */
export function handoffFallbackOpensAt(arrivedAt: string | Date): Date {
  const arrived = typeof arrivedAt === "string" ? new Date(arrivedAt) : arrivedAt;
  return new Date(arrived.getTime() + PHASE1_BOGO.handoffFallbackWaitMinutes * 60_000);
}

/**
 * Whole seconds until the fallback opens (0 once open). A locked code waits too: five quick wrong tries must not be a
 * shortcut past the wait (rls-reviewer, 2026-12-20).
 */
export function secondsUntilHandoffFallback(arrivedAt: string | Date | null, now: Date = new Date()): number | null {
  if (arrivedAt === null) return null;
  return Math.max(0, Math.ceil((handoffFallbackOpensAt(arrivedAt).getTime() - now.getTime()) / 1000));
}

export function canUseHandoffFallback(arrivedAt: string | Date | null, now: Date = new Date()): boolean {
  return secondsUntilHandoffFallback(arrivedAt, now) === 0;
}

/** "4:59", "0:05": the countdown on "Can't get the code?". */
export function formatFallbackCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** What the rider sees after a wrong code. */
export function wrongHandoffCodeMessage(triesLeft: number, locked: boolean): string {
  if (locked || triesLeft <= 0) return "Too many wrong codes. Use \"Can't get the code?\".";
  return `Wrong code, ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.`;
}

/** The text the customer's Share button sends to whoever will receive the order. */
export function handoffShareText(code: string): string {
  return `Norte handoff code for your order: ${code}`;
}

/**
 * The customer's tracker: no code row (done, cancelled or not yet taken), the code row folded away while the rider
 * is on the errand, or the full door card once the rider tapped "I'm here".
 */
export type CustomerDoorView = "none" | "code_row" | "at_door";

/**
 * What the customer's tracker shows on the way to the door. Only a high-value order has a code (decided 2026-12-20),
 * and it is known once the receipt is in, so the folded code row shows only then. The "rider is here" card shows on
 * arrival either way: with the code, or with just the amount to pay.
 */
export function customerDoorView(
  status: string,
  arrivedDropoffAt: string | null | undefined,
  hasCode: boolean,
): CustomerDoorView {
  if (status !== "in_transit") return "none";
  if (arrivedDropoffAt) return "at_door";
  return hasCode ? "code_row" : "none";
}

export type HandoffServerError =
  | { kind: "too_far"; meters: number }
  | { kind: "fallback_not_yet"; seconds: number }
  | { kind: "code_required" };

/** Reads the coded errors of migration 20251228090000 (`too_far:<m>`, `fallback_not_yet:<s>`, `handoff_code_required`). */
export function parseHandoffError(message: string | null | undefined): HandoffServerError | null {
  if (!message) return null;
  const far = /too_far:(\d+)/.exec(message);
  if (far) return { kind: "too_far", meters: Number(far[1]) };
  const wait = /fallback_not_yet:(\d+)/.exec(message);
  if (wait) return { kind: "fallback_not_yet", seconds: Number(wait[1]) };
  if (message.includes("handoff_code_required")) return { kind: "code_required" };
  return null;
}

/** "You're 450 m from the drop-off pin." Rounded to 10 m; 1 km and up in km. */
export function tooFarMessage(meters: number): string {
  const m = Math.max(0, meters);
  const distance = m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;
  return `You're ${distance} from the drop-off pin. Get within ${PHASE1_BOGO.dropoffArrivalMeters} m and try again.`;
}

/** Who received the items, when the rider left them with someone else: trimmed, 1–80 characters. */
export function cleanReceivedBy(value: string): string | null {
  const v = value.trim();
  return v.length >= 1 && v.length <= 80 ? v : null;
}

export const HANDOFF_PROBLEM_KINDS = ["left_with_someone", "customer_absent", "customer_refused"] as const;
export type HandoffProblemKind = (typeof HANDOFF_PROBLEM_KINDS)[number];

/** Ops' label for a handoff review (admin Errands → Handoff review). */
/**
 * Ops' amount (Settings) from which a rider-fronted Pabili needs the handoff code: whole pesos, blank = never.
 * Mirrors payment_settings.handoff_code_min_goods_centavos (null = never, else above zero).
 */
export function parseHandoffCodeMin(text: string): { centavos: number | null } | { error: string } {
  const clean = text.replace(/[₱,\s]/g, "");
  if (clean === "") return { centavos: null };
  if (!/^\d+$/.test(clean)) return { error: "Enter a whole peso amount, or leave it blank." };
  const php = Number(clean);
  if (php <= 0) return { error: "Enter an amount above zero, or leave it blank." };
  if (php > 1_000_000) return { error: "That amount is too large." };
  return { centavos: phpToCentavos(php) };
}

export function handoffProblemLabel(kind: HandoffProblemKind): string {
  switch (kind) {
    case "left_with_someone":
      return "Left with someone else";
    case "customer_absent":
      return "Customer not here";
    case "customer_refused":
      return "Customer refused";
  }
}
