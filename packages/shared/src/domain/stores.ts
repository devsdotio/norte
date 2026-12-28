/**
 * F2.7 store directory (ADR-037): stores a customer can pick for a Pabili. "Anywhere" stays the default; a store is
 * optional. Ops list stores in web-admin; a store a customer adds is `pending`, usable by them at once and shown to
 * everyone only after ops list it. No menus, prices or ratings: those are merchant features (Phase 2, F8.x).
 *
 * Mirrored in migration `20260115090000_stores.sql` (check constraints and RPC limits); `stores.test.ts` reads the
 * migration and fails if they drift.
 */
import type { LatLng } from "../integrations/maps";

import { haversineMeters } from "./geo";

export const StoreStatus = {
  Listed: "listed",
  Pending: "pending",
  Hidden: "hidden",
} as const;
export type StoreStatus = (typeof StoreStatus)[keyof typeof StoreStatus];
export const STORE_STATUSES: readonly StoreStatus[] = Object.values(StoreStatus);

export const StoreSource = {
  Ops: "ops",
  Customer: "customer",
  /** From a Google Maps search (the follow-up `place-search`; not built yet). */
  Google: "google",
} as const;
export type StoreSource = (typeof StoreSource)[keyof typeof StoreSource];

/** Store categories. A palengke errand is filed as "other" (the errand's category check). */
export const STORE_CATEGORY_VALUES = ["food", "grocery", "pharmacy", "palengke", "other"] as const;
export type StoreCategory = (typeof STORE_CATEGORY_VALUES)[number];

export const STORE_CATEGORY_LABELS: Record<StoreCategory, string> = {
  food: "Food",
  grocery: "Grocery",
  pharmacy: "Pharmacy",
  palengke: "Palengke",
  other: "Other",
};

export const STORE_RULES = {
  nameMinChars: 2,
  nameMaxChars: 80,
  noteMaxChars: 200,
  hoursMaxChars: 80,
  /** Stores one customer can add in a day (`customer_add_store`). */
  customerAddsPerDay: 5,
  /** How far the errand's store pin may be from the store (`customer_set_errand_store`). */
  pinMatchMeters: 150,
  /**
   * The customer's usual stores shown first in the search (`customer_recent_stores`): theirs only, the stores they
   * ordered from most often, the latest first on a tie.
   */
  recentShown: 5,
  /** Popular in the zone (`popular_stores`): delivered errands of the last 30 days... */
  popularWindowDays: 30,
  /** ...from at least 2 different customers, so no store is "popular" because of one person. */
  popularMinCustomers: 2,
  /** How many stores on Home get the "Popular" badge. */
  popularBadged: 3,
} as const;

/**
 * Listed stores for Home: the popular ones first, in the server's order (`popular_stores`), then the rest by name.
 * A popular id that isn't in `stores` (hidden since) is skipped.
 */
export function orderByPopularity<T extends { id: string; name: string }>(stores: T[], popularIds: string[]): T[] {
  const rank = new Map(popularIds.map((id, i) => [id, i]));
  return [...stores].sort((a, b) => {
    const ra = rank.get(a.id);
    const rb = rank.get(b.id);
    if (ra != null && rb != null) return ra - rb;
    if (ra != null) return -1;
    if (rb != null) return 1;
    return a.name.localeCompare(b.name);
  });
}

export function isStoreCategory(value: unknown): value is StoreCategory {
  return typeof value === "string" && (STORE_CATEGORY_VALUES as readonly string[]).includes(value);
}

export function storeCategoryLabel(value: string): string {
  return isStoreCategory(value) ? STORE_CATEGORY_LABELS[value] : "Store";
}

/** The errand category a store's errand is filed under. */
export function errandCategoryForStore(category: StoreCategory): "food" | "grocery" | "pharmacy" | "other" {
  return category === "palengke" ? "other" : category;
}

/** Validate a store a customer or ops adds. Trims; returns the clean values or the first problem. */
export function checkStoreInput(input: {
  name: string;
  category: string | null;
  note?: string | null;
  hours?: string | null;
}): { store: { name: string; category: StoreCategory; note: string | null; hours: string | null } } | { error: string } {
  const name = input.name.trim().replace(/\s+/g, " ");
  const nameLength = [...name].length;
  if (nameLength < STORE_RULES.nameMinChars) return { error: "Enter the store's name." };
  if (nameLength > STORE_RULES.nameMaxChars) return { error: `Keep the name under ${STORE_RULES.nameMaxChars} characters.` };
  if (!isStoreCategory(input.category)) return { error: "Choose what kind of store it is." };
  const note = input.note?.trim() || null;
  if (note && [...note].length > STORE_RULES.noteMaxChars) {
    return { error: `Keep the landmark under ${STORE_RULES.noteMaxChars} characters.` };
  }
  const hours = input.hours?.trim() || null;
  if (hours && [...hours].length > STORE_RULES.hoursMaxChars) {
    return { error: `Keep the hours under ${STORE_RULES.hoursMaxChars} characters.` };
  }
  return { store: { name, category: input.category, note, hours } };
}

/** The pin the customer set is close enough to the store to be that store. */
export function pinMatchesStore(pin: LatLng, store: LatLng): boolean {
  return haversineMeters(pin, store) <= STORE_RULES.pinMatchMeters;
}

function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export type SearchableStore = { id: string; name: string; category: string; note?: string | null };

/**
 * Order stores for the search box: with no text, recents then the rest by name. With text, only matches: recents
 * that match first, then names that start with it, then names with a word that starts with it, then the rest that
 * contain it (name, category or landmark). Accents and case are ignored ("Botika" finds "botika").
 */
export function rankStores<T extends SearchableStore>(stores: T[], query: string, recentIds: string[] = []): T[] {
  const q = fold(query);
  const recent = new Map(recentIds.map((id, i) => [id, i]));
  const byName = (a: T, b: T) => fold(a.name).localeCompare(fold(b.name));
  const unique = [...new Map(stores.map((s) => [s.id, s])).values()];

  if (q === "") {
    return unique.sort((a, b) => {
      const ra = recent.get(a.id);
      const rb = recent.get(b.id);
      if (ra != null || rb != null) return (ra ?? Infinity) - (rb ?? Infinity);
      return byName(a, b);
    });
  }

  const score = (s: T): number | null => {
    const name = fold(s.name);
    let base: number;
    if (name.startsWith(q)) base = 1;
    else if (name.split(" ").some((w) => w.startsWith(q))) base = 2;
    else if (name.includes(q)) base = 3;
    else if (fold(storeCategoryLabel(s.category)).startsWith(q) || fold(s.note ?? "").includes(q)) base = 4;
    else return null;
    return recent.has(s.id) ? 0 : base;
  };

  return unique
    .map((s) => ({ s, score: score(s) }))
    .filter((x): x is { s: T; score: number } => x.score != null)
    .sort((a, b) => a.score - b.score || (recent.get(a.s.id) ?? 0) - (recent.get(b.s.id) ?? 0) || byName(a.s, b.s))
    .map((x) => x.s);
}
