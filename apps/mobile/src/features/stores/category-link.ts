import type { PabiliCategory } from "@/lib/errands";

const CATEGORIES: readonly PabiliCategory[] = ["food", "grocery", "pharmacy", "other"];

/** Where a category on Home leads while there is no store list (F2.7): the request form, with the category picked. */
export function categoryRequestPath(value: PabiliCategory | "palengke"): string {
  // Palengke is filed as "other", the same as its stores (data.ts).
  return `/request?category=${value === "palengke" ? "other" : value}`;
}

/** The `category` of a request link, or null when it's missing or unknown. */
export function parseCategoryParam(value: unknown): PabiliCategory | null {
  return CATEGORIES.find((category) => category === value) ?? null;
}
