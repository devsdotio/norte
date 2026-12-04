import { brandColors, nextRiderStep, type RiderStep } from "@norte/shared";
import { Redirect, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { useAuth } from "@/lib/auth-context";
import { fetchKycDocuments } from "@/lib/kyc-upload";
import { fetchRiderIdentity } from "@/lib/rider-identity";
import { fetchOwnRiderProfile } from "@/lib/rider-profile";
import { fetchRiderVehicleDetails } from "@/lib/rider-vehicle";

const TARGET_HREFS: Record<RiderStep, Href> = {
  tier: "/(rider)/onboarding/tier" as Href,
  profile: "/(rider)/onboarding/profile" as Href,
  documents: "/(rider)/onboarding/documents" as Href,
  vehicle: "/(rider)/onboarding/vehicle" as Href,
  review: "/(rider)/onboarding/review" as Href,
  home: "/(rider)/home" as Href,
};

export default function RiderGateScreen() {
  const { user, session, loading: authLoading } = useAuth();
  const [checking, setChecking] = useState(true);
  const [target, setTarget] = useState<RiderStep>("tier");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!session || !user) {
      setChecking(false);
      return;
    }

    let cancelled = false;

    (async () => {
      const profile = await fetchOwnRiderProfile(user.id);

      const [identity, documents, vehicle] = profile
        ? await Promise.all([
            fetchRiderIdentity(user.id),
            fetchKycDocuments(user.id),
            fetchRiderVehicleDetails(user.id),
          ])
        : [null, [], null];

      if (cancelled) return;
      setTarget(
        nextRiderStep(
          profile
            ? {
                kycStatus: profile.kycStatus,
                vehicleTier: profile.vehicleTier,
                hasIdentity: identity != null,
                documents,
                vehicle,
              }
            : null,
        ),
      );
      setChecking(false);
    })().catch((err: unknown) => {
      if (cancelled) return;
      setError(err instanceof Error ? err.message : "We couldn't load your rider profile. Please try again.");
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
          backgroundColor: brandColors.graphiteNavy,
        }}
      >
        <ActivityIndicator size="large" color={brandColors.sunsetCoral} />
      </View>
    );
  }

  if (error) {
    return <Redirect href={{ pathname: "/(rider)/onboarding/tier", params: { loadError: error } }} />;
  }

  return <Redirect href={TARGET_HREFS[target]} />;
}
