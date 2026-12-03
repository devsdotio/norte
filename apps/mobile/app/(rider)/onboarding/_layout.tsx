import { Stack } from "expo-router";

import { color } from "@/components/kit";
import { OnboardingDraftProvider } from "@/features/rider/onboarding-flow";

export default function RiderOnboardingLayout() {
  return (
    <OnboardingDraftProvider>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: color.background },
        }}
      >
        <Stack.Screen name="tier" options={{ title: "Vehicle tier" }} />
        <Stack.Screen name="profile" options={{ title: "Your profile" }} />
        <Stack.Screen name="documents" options={{ title: "Documents" }} />
        <Stack.Screen name="vehicle" options={{ title: "Your unit" }} />
        <Stack.Screen name="review" options={{ title: "Review & submit" }} />
      </Stack>
    </OnboardingDraftProvider>
  );
}
