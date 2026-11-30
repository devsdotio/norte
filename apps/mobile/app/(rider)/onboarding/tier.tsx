import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Button, Screen, Subtitle, Title } from "@/components/ui";
import { PHASE1_BOGO, VehicleTier, brandColors, tierCapForVehicle } from "@norte/shared";

const TIER_OPTIONS: {
  tier: VehicleTier;
  label: string;
  hint: string;
}[] = [
  { tier: VehicleTier.MicroMobility, label: "Tier 1 · Micro", hint: "Bicycle / e-bike" },
  { tier: VehicleTier.MotoFleet, label: "Tier 2 · Motorcycle", hint: "Default moto fleet" },
  { tier: VehicleTier.LocalUtility, label: "Tier 3 · Utility", hint: "Tricycle / multicab" },
  { tier: VehicleTier.FourWheel, label: "Tier 4 · Four-wheel", hint: "Sedan / SUV" },
];

export default function RiderTierScreen() {
  const router = useRouter();
  const [selected, setSelected] = useState<VehicleTier>(VehicleTier.MotoFleet);

  return (
    <Screen>
      <Title>Rider registration</Title>
      <Subtitle>
        Choose your vehicle tier for {PHASE1_BOGO.zoneSlug}. KYC review is required before you can go
        online (F1.3 / F1.4).
      </Subtitle>

      <View style={styles.list}>
        {TIER_OPTIONS.map((opt) => {
          const active = selected === opt.tier;
          return (
            <Pressable
              key={opt.tier}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              onPress={() => setSelected(opt.tier)}
              style={[styles.card, active && styles.cardActive]}
            >
              <Text style={styles.cardTitle}>{opt.label}</Text>
              <Text style={styles.cardHint}>{opt.hint}</Text>
              <Text style={styles.cap}>
                Float cap ₱{tierCapForVehicle(opt.tier).toLocaleString("en-PH")}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Button
        label="Continue"
        onPress={() =>
          router.push({
            pathname: "/(rider)/onboarding/profile",
            params: { tier: String(selected) },
          })
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10, marginBottom: 8 },
  card: {
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 12,
    padding: 14,
    backgroundColor: "#1E293B",
  },
  cardActive: {
    borderColor: brandColors.tropicalTeal,
    backgroundColor: "#164E63",
  },
  cardTitle: { color: brandColors.white, fontSize: 16, fontWeight: "600" },
  cardHint: { color: "#94A3B8", marginTop: 4 },
  cap: { color: brandColors.freshMint, marginTop: 8, fontSize: 14 },
});