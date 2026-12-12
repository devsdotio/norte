import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useAuth } from "./auth-context";
import {
  fetchDefaultCustomerAddress,
  hasSkippedPlace,
  markPlaceSkipped,
  type CustomerAddress,
} from "./customer-address";
import { needsPlaceStep } from "./entry-route";
import { useSide } from "./side-context";

type CustomerPlaceValue = {
  /** The customer's default place, once loaded. */
  place: CustomerAddress | null;
  /** True until the place (and skip flag) for the signed-in customer is known. */
  loading: boolean;
  /** The customer chose "Skip for now" on this device. */
  skipped: boolean;
  /** Signed-in customer with no place who hasn't skipped: send to the location step. */
  needsPlace: boolean;
  setPlace: (place: CustomerAddress) => void;
  skip: () => Promise<void>;
};

/** Wait before re-reading a saved place that failed to load. */
const PLACE_RETRY_MS = 1500;

const CustomerPlaceContext = createContext<CustomerPlaceValue | null>(null);

/** Loads the signed-in account's saved place, only while it is on the ordering side (F1.13). */
export function CustomerPlaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const isCustomer = useSide().side === "customer";
  const userId = isCustomer ? (user?.id ?? null) : null;

  const [place, setPlaceState] = useState<CustomerAddress | null>(null);
  const [skipped, setSkipped] = useState(false);
  // The saved place couldn't be read (network): unknown, not missing, so the Location step isn't asked again.
  const [readFailed, setReadFailed] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      setPlaceState(null);
      setSkipped(false);
      setReadFailed(false);
      setLoadedFor(null);
      return;
    }
    let cancelled = false;
    // One retry after a short wait covers a brief network drop at launch.
    const readPlace = async () => {
      const first = await fetchDefaultCustomerAddress();
      if (!first.error) return first;
      await new Promise((resolve) => setTimeout(resolve, PLACE_RETRY_MS));
      return fetchDefaultCustomerAddress();
    };
    void Promise.all([readPlace(), hasSkippedPlace(userId)]).then(([result, wasSkipped]) => {
      if (cancelled) return;
      setPlaceState(result.address);
      setReadFailed(!!result.error);
      setSkipped(wasSkipped);
      setLoadedFor(userId);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const skip = useCallback(async () => {
    if (!userId) return;
    await markPlaceSkipped(userId);
    setSkipped(true);
  }, [userId]);

  const value = useMemo<CustomerPlaceValue>(() => {
    const loading = !!userId && loadedFor !== userId;
    return {
      place,
      loading,
      skipped,
      needsPlace: needsPlaceStep({ signedIn: !!userId, loading, hasPlace: !!place, skipped, readFailed }),
      setPlace: setPlaceState,
      skip,
    };
  }, [userId, loadedFor, place, skipped, readFailed, skip]);

  return <CustomerPlaceContext.Provider value={value}>{children}</CustomerPlaceContext.Provider>;
}

export function useCustomerPlace(): CustomerPlaceValue {
  const ctx = useContext(CustomerPlaceContext);
  if (!ctx) throw new Error("useCustomerPlace must be used within CustomerPlaceProvider");
  return ctx;
}
