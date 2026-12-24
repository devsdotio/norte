import { Redirect, Stack } from "expo-router";

import { useAuth } from "@/lib/auth-context";

import { color } from "@/components/kit";
import { ChatProvider } from "@/features/chat/chat-context";
import { PabiliListProvider } from "@/features/stores/pabili-list";

export default function CustomerLayout() {
  const { session, loading } = useAuth();

  if (!loading && !session) {
    return <Redirect href="/(auth)/phone" />;
  }

  return (
    <PabiliListProvider>
      <ChatProvider side="customer">
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: color.background },
            // One native iOS-style push on both platforms; swipe back from anywhere on iOS.
            animation: "ios_from_right",
            gestureEnabled: true,
            fullScreenGestureEnabled: true,
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="request" />
          <Stack.Screen name="sukis" />
          <Stack.Screen name="vouchers" />
          <Stack.Screen name="store/[id]" />
          <Stack.Screen name="chat" />
        </Stack>
      </ChatProvider>
    </PabiliListProvider>
  );
}
