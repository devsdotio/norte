import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { useAuth } from "@/lib/auth-context";
import { needsProfileStep } from "@/lib/customer-profile";
import { useCustomerPlace } from "@/lib/customer-place-context";
import { getAppFlavor } from "@/lib/flavor";
import { brandColors } from "@norte/shared";

export default function EntryRedirect() {
  const { session, loading: authLoading, supabaseConfigured, profile, profileLoading } = useAuth();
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
  // couldn't be read also goes to the Name step, which asks for both.
  if (!profile) {
    return <Redirect href="/(auth)/name" />;
  }
  const profileStep = needsProfileStep(profile);
  if (profileStep.name || profileStep.consent) {
    return <Redirect href="/(auth)/name" />;
  }

  if (placeState.needsPlace) {
    return <Redirect href="/(auth)/location" />;
  }

  return <Redirect href="/(customer)/(tabs)" />;
}