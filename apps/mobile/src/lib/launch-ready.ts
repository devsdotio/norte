import { useAppLock } from "@/lib/app-lock-context";
import { useAuth } from "@/lib/auth-context";
import { useCustomerPlace } from "@/lib/customer-place-context";
import { profileGate } from "@/lib/customer-profile";
import { entryRoute, type EntryRoute } from "@/lib/entry-route";
import { useRiderEntry } from "@/lib/rider-entry";
import { useSide } from "@/lib/side-context";
import { riderNeedsLock } from "@/lib/side-state";

/** Where the signed-in (or signed-out) person belongs right now; see `entryRoute`. */
export function useEntryRoute(): EntryRoute {
  const { session, loading, profile, profileLoading } = useAuth();
  const place = useCustomerPlace();
  const rider = useRiderEntry();
  const lock = useAppLock();
  const { side, standing, rememberedSide, riderStart, intent, settling } = useSide();
  return entryRoute({
    side,
    rememberedSide,
    riderStart,
    authLoading: loading,
    signedIn: !!session,
    profile: profileGate({ loading: profileLoading, profile }),
    place: { loading: place.loading, needsPlace: place.needsPlace },
    rider,
    intent,
    settling,
    riderNeedsLock: riderNeedsLock({
      lockStatus: lock.status,
      hasLock: lock.hasLock,
      standing,
      riderStart,
      rememberedSide,
    }),
  });
}

/**
 * True once the app knows where to send the person (`useEntryRoute` is no longer "wait"). The entry redirect and the
 * launch splash both wait on this, so a signed-in person goes from the splash straight to their own screen.
 */
export function useLaunchReady(): boolean {
  return useEntryRoute().kind !== "wait";
}
