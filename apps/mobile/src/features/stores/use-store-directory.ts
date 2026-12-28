import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/lib/auth-context";
import { loadStoreCache, saveStoreCache } from "@/lib/store-cache";
import { fetchPopularStoreIds, fetchRecentStoreIds, fetchStores, type DirectoryStore } from "@/lib/stores";

export type StoreDirectory = {
  /** null while nothing is known yet (no saved copy, first load still running). */
  stores: DirectoryStore[] | null;
  /** The customer's usual stores, most ordered first. */
  recentIds: string[];
  /** Popular across Bogo, most ordered first. */
  popularIds: string[];
  /** Set when the fresh load failed and there is no saved copy to show. */
  error: string | null;
  reload: () => void;
};

/**
 * The stores the customer can pick (F2.7), their usual ones and the popular ones. The copy saved on this phone shows
 * at once; the server's fresh answer replaces it and is saved for next time. A failed load keeps the saved copy.
 */
export function useStoreDirectory(): StoreDirectory {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [stores, setStores] = useState<DirectoryStore[] | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [popularIds, setPopularIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    let fresh = false;
    setError(null);
    if (userId) {
      void loadStoreCache(userId).then((cache) => {
        // The fresh answer may already be here; never put the older copy over it.
        if (!live || fresh || !cache) return;
        setStores((prev) => prev ?? cache.stores);
        setRecentIds(cache.usualIds);
        setPopularIds(cache.popularIds);
      });
    }
    void Promise.all([fetchStores(), fetchRecentStoreIds(), fetchPopularStoreIds()]).then(([result, usual, popular]) => {
      if (!live) return;
      if (result.error || !result.stores) {
        setError(result.error ?? "We couldn't load the stores.");
        setStores((prev) => prev ?? []);
        return;
      }
      fresh = true;
      setStores(result.stores);
      if (usual) setRecentIds(usual);
      if (popular) setPopularIds(popular);
      if (userId && usual && popular) void saveStoreCache(userId, { stores: result.stores, usualIds: usual, popularIds: popular });
    });
    return () => {
      live = false;
    };
  }, [tick, userId]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  // A saved copy on screen hides a failed refresh: the list still works.
  return { stores, recentIds, popularIds, error: error && stores && stores.length > 0 ? null : error, reload };
}
