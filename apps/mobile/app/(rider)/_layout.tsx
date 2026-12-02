import { Redirect, Stack } from "expo-router";

import { useAuth } from "@/lib/auth-context";

export default function RiderLayout() {
  const { session, loading } = useAuth();

  // Covers sign-out and expired sessions on every rider screen.
  if (!loading && !session) {
    return <Redirect href="/(auth)/phone" />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="gate" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="home" />
      <Stack.Screen name="jobs" />
    </Stack>
  );
}