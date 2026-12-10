import { useAuth } from "@/lib/auth-context";
import { useCustomerPlace } from "@/lib/customer-place-context";

/**
 * True once the entry screen knows where to send the user: auth has loaded and, for a signed-in user, the profile
 * and saved place have too. The entry redirect and the launch splash both wait on this.
 */
export function useLaunchReady(): boolean {
  const { session, loading: authLoading, profileLoading } = useAuth();
  const placeState = useCustomerPlace();
  return !(
    authLoading ||
    (!!session && (placeState.loading || profileLoading))
  );
}
