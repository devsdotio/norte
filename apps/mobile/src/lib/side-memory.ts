import AsyncStorage from "@react-native-async-storage/async-storage";
import type { AppSide } from "@norte/shared";

import type { KeyValueStore } from "./encrypted-storage";

/**
 * The side (customer or rider) an account last used in the one Norte app (F1.13). Kept on the phone
 * only, per account, never sent to the server. It survives sign-out. It is a convenience: a read
 * error or an unknown value means "nothing remembered", and a write error is swallowed.
 */
const key = (userId: string) => `norte.side.${userId}`;

export function createSideMemory(store: KeyValueStore) {
  return {
    async get(userId: string): Promise<AppSide | null> {
      try {
        const v = await store.getItem(key(userId));
        return v === "customer" || v === "rider" ? v : null;
      } catch {
        return null;
      }
    },
    async set(userId: string, side: AppSide): Promise<void> {
      try {
        await store.setItem(key(userId), side);
      } catch {
        // convenience only
      }
    },
  };
}

export const sideMemory = createSideMemory(AsyncStorage);
