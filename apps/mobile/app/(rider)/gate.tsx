import {
  KycStatus,
  brandColors,
  missingKycKinds,
  missingVehicleFields,
  type VehicleTier,
} from "@norte/shared";
import { Redirect, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { useAuth } from "@/lib/auth-context";
import { fetchKycDocuments } from "@/lib/kyc-upload";
import { fetchOwnRiderProfile } from "@/lib/rider-profile";
import { fetchRiderVehicleDetails } from "@/lib/rider-vehicle";

type Target = "tier" | "documents" | "vehicle" | "review" | "home";

const TARGET_HREFS: Record<Target, Href> = {
  tier: "/(rider)/onboarding/tier" as Href,
  documents: "/(rider)/onboarding/documents" as Href,
  vehicle: "/(rider)/onboarding/vehicle" as Href,
  review: "/(rider)/onboarding/review" as Href,
  home: "/(rider)/home" as Href,
};

export default function RiderGateScreen() {
  const { user, session, loading: authLoading } = useAuth();
  const [checking, setChecking] = useState(true);
  const [target, setTarget] = useState<Target>("tier");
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

      if (!profile) {
        if (!cancelled) {
          setTarget("tier");
          setChecking(false);
        }
        return;
      }

      if (profile.kycStatus === KycStatus.Approved) {
        if (!cancelled) {
          setTarget("home");
          setChecking(false);
        }
        return;
      }

      // Submitted / rejected applications go straight to the review screen,
      // which shows the per-document status and rejection reasons.
      if (
        profile.kycStatus === KycStatus.Pending ||
        profile.kycStatus === KycStatus.Resubmit ||
        profile.kycStatus === KycStatus.Rejected
      ) {
        if (!cancelled) {
          setTarget("review");
          setChecking(false);
        }
        return;
      }

      // Draft: send the rider to whichever step is still incomplete.
      const tier = profile.vehicleTier as VehicleTier;
      const [docs, vehicle] = await Promise.all([
        fetchKycDocuments(user.id),
        fetchRiderVehicleDetails(user.id),
      ]);
      const uploaded = docs
        .filter((doc) => doc.reviewStatus !== "rejected")
        .map((doc) => doc.kind);

      let next: Target = "review";
      if (missingKycKinds(tier, uploaded).length > 0) {
        next = "documents";
      } else if (missingVehicleFields(tier, vehicle).length > 0) {
        next = "vehicle";
      }

      if (!cancelled) {
        setTarget(next);
        setChecking(false);
      }
    })().catch((err: unknown) => {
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

  return <Redirect href={TARGET_HREFS[target]} />;
}
