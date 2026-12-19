import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseRecentOrders, rememberOrder, type RecentOrder } from "@norte/shared";

/**
 * Recent Pabili orders, kept on this phone only (spec 2026-12-19-pabili-flow-v3, §1). Per user, so a second
 * account on the same phone never sees them, and removed on sign-out. Storage failures are ignored: the
 * list is a shortcut, never needed to order.
 */
const key = (userId: string) => `norte.recentOrders.${userId}`;

export async function loadRecentOrders(userId: string): Promise<RecentOrder[]> {
  try {
    return parseRecentOrders(await AsyncStorage.getItem(key(userId)));
  } catch {
    return [];
  }
}

/** Adds an order and returns the new list. */
export async function saveRecentOrder(userId: string, order: RecentOrder): Promise<RecentOrder[]> {
  const next = rememberOrder(await loadRecentOrders(userId), order);
  try {
    await AsyncStorage.setItem(key(userId), JSON.stringify(next));
  } catch {
    // Not saved: the next order tries again.
  }
  return next;
}

export async function clearRecentOrders(userId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key(userId));
  } catch {
    // Nothing to do: the list is keyed by user, so another account still can't read it.
  }
}
