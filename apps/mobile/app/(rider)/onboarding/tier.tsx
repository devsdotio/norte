import { VehicleTier, tierCapForVehicle } from "@norte/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { AppScreen, BottomBar, KitButton, OptionCard, Section, space } from "@/components/kit";
import { OnboardingHeader } from "@/features/rider/OnboardingHeader";
import { TIER } from "@/features/shared/tiers";

const TIER_OPTIONS: { tier: VehicleTier; title: string; detail: string }[] = [
  { tier: VehicleTier.MicroMobility, title: "Tier 1 · Micro", detail: "Bicycle or e-bike" },
  { tier: VehicleTier.MotoFleet, title: "Tier 2 · Motorcycle", detail: "Scooter or underbone" },
  { tier: VehicleTier.LocalUtility, title: "Tier 3 · Utility", detail: "Tricycle or multicab" },
  { tier: VehicleTier.FourWheel, title: "Tier 4 · Four-wheel", detail: "Sedan, SUV or MPV" },
];

export default function RiderTierScreen() {
  const router = useRouter();
  const [selected, setSelected] = useState<VehicleTier>(VehicleTier.MotoFleet);

  return (
    <AppScreen
      header={
        <OnboardingHeader
          step="Vehicle"
          title="What do you ride?"
          onBack={router.canGoBack() ? () => router.back() : undefined}
        />
      }
      bottomBar={
        <BottomBar>
          <KitButton
            label="Continue"
            icon="arrow-forward"
            onPress={() =>
              router.push({
                pathname: "/(rider)/onboarding/profile",
                params: { tier: String(selected) },
              })
            }
          />
        </BottomBar>
      }
    >
      <Section
        title="Vehicle tier"
        hint="Your tier sets the jobs you can take and how much cash you can front."
      >
        <View accessibilityRole="radiogroup" style={{ gap: space.md }}>
          {TIER_OPTIONS.map((opt) => (
            <OptionCard
              key={opt.tier}
              icon={TIER[opt.tier]?.icon ?? "bicycle"}
              title={opt.title}
              detail={opt.detail}
              meta={`Front up to ₱${tierCapForVehicle(opt.tier).toLocaleString("en-PH")}`}
              selected={selected === opt.tier}
              onPress={() => setSelected(opt.tier)}
            />
          ))}
        </View>
      </Section>
    </AppScreen>
  );
}
