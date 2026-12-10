import { Stack } from "expo-router";

export default function AuthLayout() {
  return (
    // Steps swap in place: the shell stays visually still and only the step's
    // content changes (see AuthShell), so no slide between sign-in steps.
    <Stack screenOptions={{ headerShown: false, animation: "none" }}>
      <Stack.Screen name="phone" options={{ title: "Sign in" }} />
      <Stack.Screen name="verify" options={{ title: "Verify code" }} />
      <Stack.Screen name="name" options={{ title: "Your name", gestureEnabled: false }} />
      <Stack.Screen name="location" options={{ title: "Your place", gestureEnabled: false }} />
    </Stack>
  );
}
