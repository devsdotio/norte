import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { useAuth } from "@/lib/auth-context";
import { fetchOwnRiderProfile } from "@/lib/rider-profile";
import { brandColors } from "@norte/shared";

export default function RiderGateScreen() {
  const { user, session, loading: authLoading } = useAuth();
  const [checking, setChecking] = useState(true);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!session || !user) {
      setChecking(false);
      return;
    }

    let cancelled = false;
    fetchOwnRiderProfile(user.id)
      .then((row) => {
        if (cancelled) return;
        setNeedsOnboarding(row === null);
        setChecking(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Could not load rider profile.");
        setChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, session, user]);

  if (!authLoading && !session) {
    return <Redirect href="/(auth)/phone" />;
  }

  if (authLoading || checking) {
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

  if (error) {
    return <Redirect href={{ pathname: "/(rider)/onboarding/tier", params: { loadError: error } }} />;
  }

  if (needsOnboarding) {
    return <Redirect href="/(rider)/onboarding/tier" />;
  }

  return <Redirect href="/(rider)/home" />;
}