import { Redirect, Stack } from "expo-router";

import { useAuth } from "@/lib/auth-context";

import { color } from "@/components/kit";
import { PabiliListProvider } from "@/features/stores/pabili-list";

export default function CustomerLayout() {
  const { session, loading } = useAuth();

  if (!loading && !session) {
    return <Redirect href="/(auth)/phone" />;
  }

  return (
    <PabiliListProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.background } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="request" />
        <Stack.Screen name="store/[id]" />
      </Stack>
    </PabiliListProvider>
  );
}
