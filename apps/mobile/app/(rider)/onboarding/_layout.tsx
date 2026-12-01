import { Stack } from "expo-router";
import { brandColors } from "@norte/shared";

export default function RiderOnboardingLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: brandColors.deepMidnightNavy },
        headerTintColor: brandColors.white,
        contentStyle: { backgroundColor: brandColors.deepMidnightNavy },
      }}
    >
      <Stack.Screen name="tier" options={{ title: "Vehicle tier" }} />
      <Stack.Screen name="profile" options={{ title: "Your profile" }} />
      <Stack.Screen name="documents" options={{ title: "Documents" }} />
      <Stack.Screen name="vehicle" options={{ title: "Your unit" }} />
      <Stack.Screen name="review" options={{ title: "Review & submit" }} />
    </Stack>
  );
}
