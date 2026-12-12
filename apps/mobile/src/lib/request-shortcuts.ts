import { RequestKind } from "@norte/shared";

import type { PabiliCategory } from "./errands";

/**
 * Shortcuts that cut typing on the Request form: quick-add items, a category guessed from what was typed, and
 * one-tap budget amounts. Input helpers only: fees, caps and settlement are still decided by the server and
 * `@norte/shared`.
 */

/** Tappable items added to "What do you need?" (Pabili) or "What are we picking up?" (Padeliver). */
export const QUICK_ITEMS: Record<RequestKind, readonly string[]> = {
  [RequestKind.Pabili]: ["Rice", "Eggs", "Bread", "Water", "Medicine", "Snacks", "Load / e-wallet"],
  [RequestKind.Padeliver]: ["Documents", "Small box", "Food", "Parcel", "Keys", "Clothes"],
};

/** Adds an item to the description: a new line, unless it is already there (case ignored). */
export function addQuickItem(description: string, item: string): string {
  const lines = description
    .split(/\n|,/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.some((l) => l.toLowerCase() === item.toLowerCase())) return description;
  const trimmed = description.replace(/\s+$/, "");
  return trimmed ? `${trimmed}\n${item}` : item;
}

/** Whether a quick item is already in the description (to show its chip as picked). */
export function hasQuickItem(description: string, item: string): boolean {
  return description
    .split(/\n|,/)
    .some((l) => l.trim().toLowerCase() === item.toLowerCase());
}

const CATEGORY_WORDS: [PabiliCategory, RegExp][] = [
  ["pharmacy", /\b(medicine|meds|tablet|capsule|paracetamol|biogesic|neozep|vitamin|syrup|pharmacy|drugstore|mercury|watsons|ointment|mask)\b/i],
  ["food", /\b(jollibee|mcdo|mcdonald|chowking|inasal|lechon|burger|pizza|fries|chicken|meal|siomai|halo-?halo|milk ?tea|coffee|lunch|dinner|breakfast|ulam)\b/i],
  ["grocery", /\b(rice|bigas|egg|eggs|bread|pandesal|milk|water|sugar|salt|oil|soap|shampoo|noodles|canned|sardines|coffee|grocery|gaisano|detergent|diaper)\b/i],
];

/**
 * Category guessed from the description, or null when nothing matches. Pharmacy wins over food and grocery
 * (medicine needs a pharmacy even in a mixed list); food over grocery.
 */
export function guessCategory(description: string): PabiliCategory | null {
  for (const [category, words] of CATEGORY_WORDS) {
    if (words.test(description)) return category;
  }
  return null;
}

const BUDGET_PRESETS_PHP = [200, 500, 1000, 2000] as const;

/**
 * One-tap budget amounts. With a goods limit (a new customer's cash-on-delivery cap), amounts above it are left out
 * and the limit itself is offered, so a tap never makes an order the server will refuse.
 */
export function budgetPresetsPhp(goodsLimitPhp: number | null): number[] {
  if (goodsLimitPhp == null || !(goodsLimitPhp > 0)) return [...BUDGET_PRESETS_PHP];
  const under = BUDGET_PRESETS_PHP.filter((p) => p < goodsLimitPhp);
  return [...under, Math.floor(goodsLimitPhp)];
}
