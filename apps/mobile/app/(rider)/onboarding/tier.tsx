import { VehicleTier, canEditKyc, tierCapForVehicle } from "@norte/shared";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import {
  AppScreen,
  BottomBar,
  KitButton,
  Notice,
  OptionCard,
  Section,
  color,
  space,
} from "@/components/kit";
import { onboardingHeader } from "@/features/rider/OnboardingHeader";
import { SideSwitchFooter } from "@/features/shared/SideSwitchRow";
import { useOnboardingDraft, useOnboardingNav } from "@/features/rider/onboarding-flow";
import { TIER } from "@/features/shared/tiers";
import { useAuth } from "@/lib/auth-context";
import { friendlyRiderKycError } from "@/lib/rider-errors";
import { fetchOwnRiderProfile } from "@/lib/rider-profile";

const TIER_OPTIONS: { tier: VehicleTier; title: string; detail: string }[] = [
  { tier: VehicleTier.MicroMobility, title: "Tier 1 · Micro", detail: "Bicycle or e-bike" },
  { tier: VehicleTier.MotoFleet, title: "Tier 2 · Motorcycle", detail: "Scooter or underbone" },
  { tier: VehicleTier.LocalUtility, title: "Tier 3 · Utility", detail: "Tricycle or multicab" },
  { tier: VehicleTier.FourWheel, title: "Tier 4 · Four-wheel", detail: "Sedan, SUV or MPV" },
];

export default function RiderTierScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const draft = useOnboardingDraft();
  const nav = useOnboardingNav();
  const { loadError } = useLocalSearchParams<{ loadError?: string }>();

  // Coming back to this step keeps the tier the rider picked or already saved;
  // defaulting to Tier 2 here would quietly change a saved tier on Continue.
  const [selected, setSelected] = useState<VehicleTier | null>(draft.get().tier ?? null);
  const [loading, setLoading] = useState(selected == null);
  const [error, setError] = useState<string | null>(
    loadError ? friendlyRiderKycError(loadError) : null,
  );

  useEffect(() => {
    if (selected != null) return;
    if (!user) {
      setSelected(VehicleTier.MotoFleet);
      setLoading(false);
      return;
    }
    let cancelled = false;
    fetchOwnRiderProfile(user.id)
      .then((profile) => {
        if (cancelled) return;
        if (profile && !canEditKyc(profile.kycStatus)) {
          router.replace("/(rider)/onboarding/review" as Href);
          return;
        }
        setSelected(profile?.vehicleTier ?? VehicleTier.MotoFleet);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(friendlyRiderKycError(err instanceof Error ? err.message : null));
        setSelected(VehicleTier.MotoFleet);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, router, selected]);

  function choose(tier: VehicleTier) {
    setSelected(tier);
    draft.patch({ tier });
  }

  function onContinue() {
    if (selected == null) return;
    draft.patch({ tier: selected });
    router.push({
      pathname: "/(rider)/onboarding/profile",
      params: { tier: String(selected) },
    });
  }

  return (
    <AppScreen
      {...onboardingHeader({
        step: "Vehicle",
        title: "What do you ride?",
        onBack: router.canGoBack() ? () => nav.backFrom("Vehicle", selected) : undefined,
      })}
      bottomBar={
        <BottomBar>
          <KitButton
            label="Continue to profile"
            icon="arrow-forward"
            onPress={onContinue}
            disabled={selected == null}
          />
        </BottomBar>
      }
    >
      {error ? <Notice>{error}</Notice> : null}
      <Section
        title="Vehicle tier"
        hint="Your tier sets the jobs you can take and how much cash you can front."
      >
        {loading ? (
          <ActivityIndicator color={color.text} style={{ marginTop: space.xl }} />
        ) : (
          <View accessibilityRole="radiogroup" style={{ gap: space.md }}>
            {TIER_OPTIONS.map((opt) => (
              <OptionCard
                key={opt.tier}
                icon={TIER[opt.tier]?.icon ?? "bicycle"}
                title={opt.title}
                detail={opt.detail}
                meta={`Front up to ₱${tierCapForVehicle(opt.tier).toLocaleString("en-PH")}`}
                selected={selected === opt.tier}
                onPress={() => choose(opt.tier)}
              />
            ))}
          </View>
        )}
      </Section>
      <SideSwitchFooter />
    </AppScreen>
  );
}
