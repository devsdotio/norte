import { useCallback, useEffect, useState } from "react";

import { fetchRecentStoreIds, fetchStores, type DirectoryStore } from "@/lib/stores";

export type StoreDirectory = {
  /** null while the first load runs. */
  stores: DirectoryStore[] | null;
  recentIds: string[];
  error: string | null;
  reload: () => void;
};

/** The stores the customer can pick (F2.7) and their recent ones. Loads once per screen; `reload` tries again. */
export function useStoreDirectory(): StoreDirectory {
  const [stores, setStores] = useState<DirectoryStore[] | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    void Promise.all([fetchStores(), fetchRecentStoreIds()]).then(([result, recents]) => {
      if (!live) return;
      if (result.error) {
        setError(result.error);
        setStores((prev) => prev ?? []);
        return;
      }
      setStores(result.stores ?? []);
      setRecentIds(recents);
    });
    return () => {
      live = false;
    };
  }, [tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { stores, recentIds, error, reload };
}
