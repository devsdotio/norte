import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { useAuth } from "@/lib/auth-context";
import { getAppFlavor } from "@/lib/flavor";
import { brandColors } from "@norte/shared";

export default function EntryRedirect() {
  const { session, loading, supabaseConfigured } = useAuth();
  const flavor = getAppFlavor();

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
          backgroundColor: brandColors.deepMidnightNavy,
        }}
      >
        <ActivityIndicator size="large" color={brandColors.tropicalTeal} />
      </View>
    );
  }

  if (!session) {
    return <Redirect href="/(auth)/phone" />;
  }

  if (flavor === "rider") {
    return <Redirect href="/(rider)/gate" />;
  }

  return <Redirect href="/(customer)/(tabs)" />;
}