import { Stack } from "expo-router";

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="phone" options={{ title: "Sign in" }} />
      <Stack.Screen name="verify" options={{ title: "Verify code" }} />
      <Stack.Screen name="location" options={{ title: "Your place", gestureEnabled: false }} />
    </Stack>
  );
}
