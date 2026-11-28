import { Stack } from "expo-router";

export default function AuthLayout() {
  return (
    <Stack>
      <Stack.Screen name="phone" options={{ title: "Sign in", headerLargeTitle: false }} />
      <Stack.Screen name="verify" options={{ title: "Verify code" }} />
    </Stack>
  );
}