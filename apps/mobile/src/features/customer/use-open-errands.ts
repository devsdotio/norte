import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { useAuth } from "@/lib/auth-context";
import { fetchOpenCustomerErrands, type ErrandRow } from "@/lib/errands";
import { useLiveErrands } from "@/lib/use-live-errands";

/**
 * The customer's errands in progress, for Home. Read each time the screen shows; live updates only while it is on
 * screen with one open, so an idle customer holds no channel (docs/SCALABILITY.md).
 */
export function useOpenErrands(): ErrandRow[] {
  const { user } = useAuth();
  const userId = user?.id;
  const [errands, setErrands] = useState<ErrandRow[]>([]);
  const [focused, setFocused] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    const result = await fetchOpenCustomerErrands(userId);
    // A failed read keeps the last ones: Activity is where errors are told.
    if (result.errands) setErrands(result.errands);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void load();
      return () => setFocused(false);
    }, [load]),
  );
  useLiveErrands(userId && focused && errands.length > 0 ? { customerId: userId } : null, () => void load());

  return errands;
}
