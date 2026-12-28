import { STORE_CATEGORY_LABELS, STORE_CATEGORY_VALUES, isStoreCategory, type StoreCategory } from "@norte/shared";

import type { IconName } from "@/components/kit";

/** How each store category looks on Home and in the store search (F2.7). Labels come from `@norte/shared`. */
const LOOK: Record<StoreCategory, { icon: IconName; tone: "coral" | "blue" | "graphite" }> = {
  food: { icon: "fast-food-outline", tone: "coral" },
  grocery: { icon: "basket-outline", tone: "coral" },
  pharmacy: { icon: "medkit-outline", tone: "blue" },
  palengke: { icon: "fish-outline", tone: "graphite" },
  other: { icon: "pricetag-outline", tone: "graphite" },
};

export const STORE_CATEGORIES: { value: StoreCategory; label: string; icon: IconName }[] = STORE_CATEGORY_VALUES.map(
  (value) => ({ value, label: STORE_CATEGORY_LABELS[value], icon: LOOK[value].icon }),
);

export function storeLook(category: string): { icon: IconName; tone: "coral" | "blue" | "graphite" } {
  return isStoreCategory(category) ? LOOK[category] : LOOK.other;
}
