import {
  Figtree_400Regular,
  Figtree_500Medium,
  Figtree_600SemiBold,
  Figtree_700Bold,
  Figtree_800ExtraBold,
  useFonts,
} from "@expo-google-fonts/figtree";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

import { AuthProvider } from "@/lib/auth-context";
import { CustomerPlaceProvider } from "@/lib/customer-place-context";
import { brandColors } from "@norte/shared";

export default function RootLayout() {
  // Figtree is the brand typeface (see `font` in components/kit/theme). Keys must match `font`.
  const [fontsLoaded, fontError] = useFonts({
    Figtree_400Regular,
    Figtree_500Medium,
    Figtree_600SemiBold,
    Figtree_700Bold,
    Figtree_800ExtraBold,
  });

  // Hold the first frame until the fonts are ready; on a load error, fall back to the system font.
  if (!fontsLoaded && !fontError) return null;

  return (
    <AuthProvider>
      <CustomerPlaceProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            // Every route draws its own header (AppHeader / auth hero).
            headerShown: false,
            headerStyle: { backgroundColor: brandColors.graphiteNavy },
            headerTintColor: brandColors.white,
            headerShadowVisible: false,
            contentStyle: { backgroundColor: brandColors.graphiteNavy },
            // Between whole areas (sign-in → Home) a short fade, not a slide.
            animation: "fade",
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
          <Stack.Screen name="(customer)" options={{ headerShown: false }} />
          <Stack.Screen name="(rider)" options={{ headerShown: false }} />
          <Stack.Screen name="prototype" options={{ headerShown: false }} />
          <Stack.Screen name="privacy" options={{ headerShown: false, animation: "slide_from_right" }} />
        </Stack>
      </CustomerPlaceProvider>
    </AuthProvider>
  );
}