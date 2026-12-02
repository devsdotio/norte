import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { AuthProvider } from "@/lib/auth-context";
import { brandColors } from "@norte/shared";

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          // Every route draws its own header (AppHeader / auth hero).
          headerShown: false,
          headerStyle: { backgroundColor: brandColors.graphiteNavy },
          headerTintColor: brandColors.white,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: brandColors.graphiteNavy },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(customer)" options={{ headerShown: false }} />
        <Stack.Screen name="(rider)" options={{ headerShown: false }} />
        <Stack.Screen name="prototype" options={{ headerShown: false }} />
      </Stack>
    </AuthProvider>
  );
}