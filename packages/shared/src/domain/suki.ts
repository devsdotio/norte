/**
 * Suki riders (F9.5, ADR-045): a customer saves a rider they know to book them directly.
 * The server enforces these in `20251215090000_customer_sukis.sql` (`set_suki`);
 * the app uses them to say so first.
 *
 * Suki is the customer's choice, unlocked after 3 delivered errands with the rider. It never changes the
 * rider list, which stays nearest first; booking a suki still goes through every rider check.
 */

export const SUKI = {
  /** Delivered errands with a rider before the customer can save them. */
  minErrandsTogether: 3,
  /** Sukis per customer. */
  maxPerCustomer: 10,
} as const;

/** What the server says about a suki right now: a word, never a position. */
export type SukiAvailability = "available" | "busy" | "offline";

export function isSukiAvailability(value: unknown): value is SukiAvailability {
  return value === "available" || value === "busy" || value === "offline";
}

export function sukiAvailabilityLabel(state: SukiAvailability): string {
  switch (state) {
    case "available":
      return "Available";
    case "busy":
      return "On a job";
    default:
      return "Offline";
  }
}

const AVAILABILITY_ORDER: Record<SukiAvailability, number> = { available: 0, busy: 1, offline: 2 };

/** Home row order: available first, then on a job, then offline; oldest suki first within each. */
export function sortSukis<T extends { availability: SukiAvailability; createdAt: string }>(sukis: readonly T[]): T[] {
  return [...sukis].sort(
    (a, b) =>
      AVAILABILITY_ORDER[a.availability] - AVAILABILITY_ORDER[b.availability] ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

/** Can this customer save the rider now? (The server checks again.) */
export function canAddSuki(input: { errandsTogether: number; isSuki: boolean; sukiCount: number }): boolean {
  return (
    !input.isSuki &&
    input.errandsTogether >= SUKI.minErrandsTogether &&
    input.sukiCount < SUKI.maxPerCustomer
  );
}

/**
 * The quiet line on a delivered errand before the unlock: "2 more errands with Juan to make him your suki".
 * Null once unlocked, already a suki, or before any errand was delivered.
 */
export function sukiUnlockHint(input: { errandsTogether: number; isSuki: boolean; name: string }): string | null {
  if (input.isSuki || input.errandsTogether < 1) return null;
  const left = SUKI.minErrandsTogether - input.errandsTogether;
  if (left <= 0) return null;
  return `${left} more ${left === 1 ? "errand" : "errands"} with ${input.name} to make them your suki`;
}

/** "Book Ana": the first name of a short name like "Ana R.". */
export function sukiFirstName(shortName: string): string {
  return shortName.trim().split(/\s+/)[0] || shortName;
}

/** "8 errands together" */
export function errandsTogetherLabel(count: number): string {
  return `${count} ${count === 1 ? "errand" : "errands"} together`;
}
