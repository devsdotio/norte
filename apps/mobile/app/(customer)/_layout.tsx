import { Stack } from "expo-router";

import { color } from "@/components/kit";
import { PabiliListProvider } from "@/features/stores/pabili-list";

export default function CustomerLayout() {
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
