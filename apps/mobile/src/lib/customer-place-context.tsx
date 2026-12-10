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
import { getAppFlavor } from "./flavor";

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

const CustomerPlaceContext = createContext<CustomerPlaceValue | null>(null);

/** Loads the signed-in customer's saved place (customer flavor only). */
export function CustomerPlaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const isCustomer = getAppFlavor() === "customer";
  const userId = isCustomer ? (user?.id ?? null) : null;

  const [place, setPlaceState] = useState<CustomerAddress | null>(null);
  const [skipped, setSkipped] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      setPlaceState(null);
      setSkipped(false);
      setLoadedFor(null);
      return;
    }
    let cancelled = false;
    void Promise.all([fetchDefaultCustomerAddress(), hasSkippedPlace(userId)]).then(
      ([result, wasSkipped]) => {
        if (cancelled) return;
        setPlaceState(result.address);
        setSkipped(wasSkipped);
        setLoadedFor(userId);
      },
    );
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
      needsPlace: !!userId && !loading && !place && !skipped,
      setPlace: setPlaceState,
      skip,
    };
  }, [userId, loadedFor, place, skipped, skip]);

  return <CustomerPlaceContext.Provider value={value}>{children}</CustomerPlaceContext.Provider>;
}

export function useCustomerPlace(): CustomerPlaceValue {
  const ctx = useContext(CustomerPlaceContext);
  if (!ctx) throw new Error("useCustomerPlace must be used within CustomerPlaceProvider");
  return ctx;
}
