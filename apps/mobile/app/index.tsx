import { Redirect } from "expo-router";

import { LaunchLoading } from "@/components/launch-loading";
import { ProfileRetry } from "@/features/customer/ProfileRetry";
import { useAuth } from "@/lib/auth-context";
import { useEntryRoute } from "@/lib/launch-ready";
import { useRiderEntryRetry } from "@/lib/rider-entry";

/**
 * Entry: sends the person where `entryRoute` says. The launch splash (SplashOverlay, in the root layout) covers this
 * screen until the route is known, so a returning user sees the splash hand straight over to their own screen.
 */
export default function EntryRedirect() {
  const { supabaseConfigured, profileError, refreshProfile, signOut } = useAuth();
  const route = useEntryRoute();
  const retryRiderEntry = useRiderEntryRetry();

  if (!supabaseConfigured) {
    return <Redirect href={{ pathname: "/(auth)/phone", params: { config: "missing" } }} />;
  }
  if (route.kind === "wait") return <LaunchLoading />;
  if (route.kind === "retry") {
    return (
      <ProfileRetry
        message={profileError ?? "We couldn't load your account. Check your connection and try again."}
        onRetry={() => {
          // Either the customer profile or the rider standing couldn't be read: read both again.
          retryRiderEntry();
          void refreshProfile();
        }}
        onSignOut={() => void signOut()}
      />
    );
  }
  return <Redirect href={route.href} />;
}
