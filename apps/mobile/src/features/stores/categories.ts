import { STORE_CATEGORY_LABELS, STORE_CATEGORY_VALUES, isStoreCategory, type StoreCategory } from "@norte/shared";

import type { IconName } from "@/components/kit";

/** How each store category looks on Home and in the store search (F2.7). Labels come from `@norte/shared`. */
const LOOK: Record<StoreCategory, { icon: IconName }> = {
  food: { icon: "fast-food-outline" },
  grocery: { icon: "basket-outline" },
  pharmacy: { icon: "medkit-outline" },
  palengke: { icon: "fish-outline" },
  other: { icon: "pricetag-outline" },
};

export const STORE_CATEGORIES: { value: StoreCategory; label: string; icon: IconName }[] = STORE_CATEGORY_VALUES.map(
  (value) => ({ value, label: STORE_CATEGORY_LABELS[value], icon: LOOK[value].icon }),
);

export function storeLook(category: string): { icon: IconName } {
  return isStoreCategory(category) ? LOOK[category] : LOOK.other;
}
