import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { useAuth } from "@/lib/auth-context";
import { useCustomerPlace } from "@/lib/customer-place-context";
import { getAppFlavor } from "@/lib/flavor";
import { brandColors } from "@norte/shared";

export default function EntryRedirect() {
  const { session, loading: authLoading, supabaseConfigured } = useAuth();
  const placeState = useCustomerPlace();
  const flavor = getAppFlavor();
  const loading = authLoading || (!!session && placeState.loading);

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

  if (placeState.needsPlace) {
    return <Redirect href="/(auth)/location" />;
  }

  return <Redirect href="/(customer)/(tabs)" />;
}