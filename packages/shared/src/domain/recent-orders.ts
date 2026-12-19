/**
 * Recent Pabili orders kept on the customer's phone, for one-tap reorder on the first order step
 * (spec 2026-12-19-pabili-flow-v3). Pure rules only: the app stores the list (AsyncStorage, per user,
 * cleared on sign-out). Nothing here goes to the server.
 */

/** How many recent orders the phone keeps. */
export const RECENT_ORDERS_KEPT = 5;

/** Longest label on a recent-order chip, in characters, before it is cut with "…". */
export const RECENT_ORDER_LABEL_MAX = 28;

export type RecentOrder = {
  /** What to buy, as typed (trimmed). */
  description: string;
  /** The item budget in whole pesos, > 0. */
  budgetPhp: number;
  /** The Pabili category, if one was picked. */
  category: string | null;
  /** ISO time it was ordered. */
  orderedAt: string;
};

/** Same text, ignoring case and spacing: used to keep one entry per order. */
function sameOrderKey(description: string): string {
  return description.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * The list after an order: the new one first, an earlier entry with the same items removed,
 * at most RECENT_ORDERS_KEPT. An order with no items or no budget isn't remembered.
 */
export function rememberOrder(list: readonly RecentOrder[], order: RecentOrder): RecentOrder[] {
  const description = order.description.trim();
  if (description === "" || !Number.isFinite(order.budgetPhp) || order.budgetPhp <= 0) return [...list];
  const key = sameOrderKey(description);
  const kept = list.filter((o) => sameOrderKey(o.description) !== key);
  return [{ ...order, description }, ...kept].slice(0, RECENT_ORDERS_KEPT);
}

function isRecentOrder(value: unknown): value is RecentOrder {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.description === "string" &&
    v.description.trim() !== "" &&
    typeof v.budgetPhp === "number" &&
    Number.isFinite(v.budgetPhp) &&
    v.budgetPhp > 0 &&
    (v.category === null || typeof v.category === "string") &&
    typeof v.orderedAt === "string"
  );
}

/** Reads what the phone stored; anything unreadable is dropped, never thrown. */
export function parseRecentOrders(raw: string | null | undefined): RecentOrder[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecentOrder).slice(0, RECENT_ORDERS_KEPT);
  } catch {
    return [];
  }
}

/** The chip label: the items on one line, cut to RECENT_ORDER_LABEL_MAX characters. */
export function recentOrderLabel(order: Pick<RecentOrder, "description">): string {
  const oneLine = order.description.trim().replace(/\s+/g, " ");
  if (oneLine.length <= RECENT_ORDER_LABEL_MAX) return oneLine;
  return `${oneLine.slice(0, RECENT_ORDER_LABEL_MAX - 1).trimEnd()}…`;
}
