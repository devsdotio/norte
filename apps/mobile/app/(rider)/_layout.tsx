import { Redirect, Stack, useSegments } from "expo-router";

import { ChatProvider } from "@/features/chat/chat-context";
import { useAuth } from "@/lib/auth-context";
import { useSide } from "@/lib/side-context";
import { shutOutOfRiderScreens } from "@/lib/side-state";

export default function RiderLayout() {
  const { session, loading } = useAuth();
  const { standing, riderStart } = useSide();
  const segments = useSegments() as string[];

  // Covers sign-out and expired sessions on every rider screen.
  if (!loading && !session) {
    return <Redirect href="/(auth)/phone" />;
  }

  // An account with no rider row never sees rider screens (F1.13), except the onboarding screens it reaches through
  // "Become a rider". While the standing is loading or unknown, the entry and the gate decide.
  if (session && shutOutOfRiderScreens({ standing, riderStart, onboarding: segments[1] === "onboarding" })) {
    return <Redirect href="/" />;
  }

  return (
    <ChatProvider side="rider">
      <Stack
        screenOptions={{
          headerShown: false,
          animation: "ios_from_right",
          gestureEnabled: true,
          fullScreenGestureEnabled: true,
        }}
      >
        <Stack.Screen name="gate" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="credit" />
        <Stack.Screen name="ride-permits" />
        <Stack.Screen name="job-chat" />
      </Stack>
    </ChatProvider>
  );
}
