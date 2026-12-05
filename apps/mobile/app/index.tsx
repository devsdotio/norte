import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { useAuth } from "@/lib/auth-context";
import { ProfileRetry } from "@/features/customer/ProfileRetry";
import { profileGate } from "@/lib/customer-profile";
import { useCustomerPlace } from "@/lib/customer-place-context";
import { getAppFlavor } from "@/lib/flavor";
import { brandColors } from "@norte/shared";

export default function EntryRedirect() {
  const {
    session,
    loading: authLoading,
    supabaseConfigured,
    profile,
    profileLoading,
    profileError,
    refreshProfile,
    signOut,
  } = useAuth();
  const placeState = useCustomerPlace();
  const flavor = getAppFlavor();
  const loading = authLoading || (!!session && (placeState.loading || profileLoading));

  if (!supabaseConfigured) {
    return (
      <Redirect href={{ pathname: "/(auth)/phone", params: { config: "missing" } }} />
    );
  }

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: brandColors.graphiteNavy,
        }}
      >
        <ActivityIndicator size="large" color={brandColors.sunsetCoral} />
      </View>
    );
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
    return <ProfileRetry message={profileError} onRetry={() => void refreshProfile()} onSignOut={() => void signOut()} />;
  }
  if (gate.name || gate.consent) {
    return <Redirect href="/(auth)/name" />;
  }

  if (placeState.needsPlace) {
    return <Redirect href="/(auth)/location" />;
  }

  return <Redirect href="/(customer)/(tabs)" />;
}