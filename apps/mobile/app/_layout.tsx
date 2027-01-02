// Each weight by its own path: the package index pulls in every weight and italic.
import { Figtree_400Regular } from "@expo-google-fonts/figtree/400Regular";
import { Figtree_500Medium } from "@expo-google-fonts/figtree/500Medium";
import { Figtree_600SemiBold } from "@expo-google-fonts/figtree/600SemiBold";
import { Figtree_700Bold } from "@expo-google-fonts/figtree/700Bold";
import { Figtree_800ExtraBold } from "@expo-google-fonts/figtree/800ExtraBold";
import { useFonts } from "@expo-google-fonts/figtree/useFonts";
import { Stack, useNavigationContainerRef } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect } from "react";
import { View } from "react-native";

import { AppStatusGate } from "@/components/app-status/AppStatusGate";
import { HideWhileLocked, LockScreen } from "@/components/lock/LockScreen";
import { CaptureRecovery } from "@/components/CaptureRecovery";
import { PushBridge } from "@/components/PushBridge";
import { SplashOverlay } from "@/components/splash/SplashOverlay";
import { AppLockProvider } from "@/lib/app-lock-context";
import { AuthProvider } from "@/lib/auth-context";
import { navigationIntegration, Sentry } from "@/lib/crash-reporting";
import { CustomerPlaceProvider } from "@/lib/customer-place-context";
import { RiderEntryProvider } from "@/lib/rider-entry";
import { SideProvider } from "@/lib/side-context";
import { brandColors } from "@norte/shared";

// Keep the blue native splash up until the fonts are in and the first frame has laid out (Expo: call at module scope).
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function RootLayout() {
  // Screen-change tracing for crash reports (ADR-058): Sentry follows Expo Router's navigation container.
  const navigationRef = useNavigationContainerRef();
  useEffect(() => {
    if (navigationRef) navigationIntegration.registerNavigationContainer(navigationRef);
  }, [navigationRef]);

  // Figtree is the brand typeface (see `font` in components/kit/theme). Keys must match `font`.
  const [fontsLoaded, fontError] = useFonts({
    Figtree_400Regular,
    Figtree_500Medium,
    Figtree_600SemiBold,
    Figtree_700Bold,
    Figtree_800ExtraBold,
  });

  const ready = fontsLoaded || !!fontError;
  // Hand over from the native splash only once our first frame is laid out (the index screen draws on blue), so
  // there's no flash. The root stays Graphite Navy so fades between navy screens never show blue through.
  const onRootLayout = useCallback(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  // Hold the first frame until the fonts are ready; on a load error, fall back to the system font.
  if (!ready) return null;

  return (
    <View
      style={{ flex: 1, backgroundColor: brandColors.graphiteNavy }}
      onLayout={onRootLayout}
    >
      <AuthProvider>
        <AppLockProvider>
          <RiderEntryProvider>
            {/* The side (ordering or riding) reads the rider standing; the saved place reads the side. */}
            <SideProvider>
              <CustomerPlaceProvider>
                <StatusBar style="light" />
                {/* App status (design 2026-12-29): update screen below the minimum version, outage / info banner. */}
                <AppStatusGate>
                <HideWhileLocked>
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
                    <Stack.Screen
                      name="index"
                      // The launch splash draws on Electric Blue; other screens keep Graphite Navy.
                      options={{
                        headerShown: false,
                        contentStyle: { backgroundColor: brandColors.electricBlue },
                      }}
                    />
                    {/* The same screen on its own path, for a side switch (ENTRY_PATH). */}
                    <Stack.Screen
                      name="entry"
                      options={{
                        headerShown: false,
                        contentStyle: { backgroundColor: brandColors.electricBlue },
                      }}
                    />
                    <Stack.Screen name="(auth)" options={{ headerShown: false }} />
                    <Stack.Screen
                      name="(customer)"
                      options={{ headerShown: false }}
                    />
                    <Stack.Screen name="(rider)" options={{ headerShown: false }} />
                    <Stack.Screen name="prototype" options={{ headerShown: false }} />
                    <Stack.Screen
                      name="privacy"
                      options={{ headerShown: false, animation: "slide_from_right" }}
                    />
                    <Stack.Screen
                      name="delete-account"
                      options={{ headerShown: false, animation: "slide_from_right" }}
                    />
                  </Stack>
                </HideWhileLocked>
                </AppStatusGate>
                {/* Push (F5.6): registers this phone and opens tapped pushes; renders nothing. */}
                <PushBridge />
                {/* Gives a form its draft and photo back after Android closed the app behind the camera; renders nothing. */}
                <CaptureRecovery />
                {/* App lock (F1.12): over the screens, which keep running underneath. */}
                <LockScreen />
                {/* Over everything once per cold start; the first route draws underneath it. */}
                <SplashOverlay />
              </CustomerPlaceProvider>
            </SideProvider>
          </RiderEntryProvider>
        </AppLockProvider>
      </AuthProvider>
    </View>
  );
}

// Reports render crashes and records touch breadcrumbs (scrubbed, ADR-058).
export default Sentry.wrap(RootLayout);
