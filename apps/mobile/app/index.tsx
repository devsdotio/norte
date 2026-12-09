import { Redirect } from "expo-router";

import { LaunchLoading } from "@/components/launch-loading";
import { useAuth } from "@/lib/auth-context";
import { ProfileRetry } from "@/features/customer/ProfileRetry";
import { profileGate } from "@/lib/customer-profile";
import { useCustomerPlace } from "@/lib/customer-place-context";
import { getAppFlavor } from "@/lib/flavor";
import { useLaunchReady } from "@/lib/launch-ready";

export default function EntryRedirect() {
  const {
    session,
    supabaseConfigured,
    profile,
    profileLoading,
    profileError,
    refreshProfile,
    signOut,
  } = useAuth();
  const placeState = useCustomerPlace();
  const flavor = getAppFlavor();
  // The launch splash (SplashOverlay, in the root layout) covers this screen until the same condition holds.
  const loading = !useLaunchReady();

  if (!supabaseConfigured) {
    return (
      <Redirect
        href={{ pathname: "/(auth)/phone", params: { config: "missing" } }}
      />
    );
  }

  if (loading) {
    return <LaunchLoading />;
  }

  if (!session) {
    return <Redirect href="/(auth)/phone" />;
  }

  if (flavor === "rider") {
    return <Redirect href="/(rider)/gate" />;
  }

  // Name and privacy consent come before the place (F1.2). A profile that
  // couldn't be read decides nothing: offer a retry, never the Name step.
  const gate = profileGate({ loading: profileLoading, profile });
  if (gate.kind !== "step") {
    return (
      <ProfileRetry
        message={profileError}
        onRetry={() => void refreshProfile()}
        onSignOut={() => void signOut()}
      />
    );
  }
  if (gate.name || gate.consent) {
    return <Redirect href="/(auth)/name" />;
  }

  if (placeState.needsPlace) {
    return <Redirect href="/(auth)/location" />;
  }

  return <Redirect href="/(customer)/(tabs)" />;
}
