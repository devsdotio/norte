import type { ExpoConfig, ConfigContext } from "expo/config";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { withAndroidManifest } from "expo/config-plugins";

type AppFlavor = "customer" | "rider";

const flavor = (process.env.EXPO_PUBLIC_APP_FLAVOR ?? "customer") as AppFlavor;

const byFlavor = {
  customer: {
    name: "Norte",
    slug: "norte-customer",
    scheme: "norte-customer",
    iosBundleId: "com.norte.customer",
    androidPackage: "com.norte.customer",
    // From `eas init` with EXPO_PUBLIC_APP_FLAVOR=customer (README → "Push notifications"). Empty = no EAS project yet.
    easProjectId: "0b9ee4f3-a564-4fbd-9757-45f3450274ad",
    locationPermission:
      "Norte uses your location to fill in your barangay and to find riders near you. It is read only when you tap to use it.",
  },
  rider: {
    name: "Norte Rider",
    slug: "norte-rider",
    scheme: "norte-rider",
    iosBundleId: "com.norte.rider",
    androidPackage: "com.norte.rider",
    // From `eas init` with EXPO_PUBLIC_APP_FLAVOR=rider. Empty = no EAS project yet.
    easProjectId: "bc713ea5-19ab-4bfe-8f1f-666b343c39f9",
    locationPermission:
      "Norte shares your location only while you are online so customers can pick a nearby rider. Location stops updating when you go offline.",
  },
} as const satisfies Record<AppFlavor, {
  name: string;
  slug: string;
  scheme: string;
  iosBundleId: string;
  androidPackage: string;
  easProjectId: string;
  locationPermission: string;
}>;

const active =
  flavor in byFlavor ? byFlavor[flavor as keyof typeof byFlavor] : byFlavor.customer;

/**
 * Firebase config for FCM (push, F5.6). Holds public identifiers only (Expo docs: safe to commit); the FCM
 * service-account key is a secret and goes to EAS (`eas credentials`), never into the repo. Until the file is
 * added, builds are made without it and the app simply gets no push token.
 */
const googleServicesFile = existsSync(join(__dirname, "google-services.json")) ? "./google-services.json" : undefined;

/**
 * Nightly e2e only (.github/workflows/nightly-e2e.yml, job `mobile`): the release APK talks to the
 * local Supabase stack over plain http://10.0.2.2, which Android blocks unless cleartext is allowed.
 * Off unless NORTE_E2E_CLEARTEXT=1 at prebuild, so normal builds are unchanged.
 */
function withE2eCleartext(cfg: ExpoConfig): ExpoConfig {
  if (process.env.NORTE_E2E_CLEARTEXT !== "1") return cfg;
  return withAndroidManifest(cfg, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    if (app) app.$["android:usesCleartextTraffic"] = "true";
    return mod;
  });
}

export default ({ config }: ConfigContext): ExpoConfig => withE2eCleartext({
  ...config,
  name: active.name,
  slug: active.slug,
  // Expo account that owns both EAS projects.
  owner: "rrndxx",
  version: "0.0.1",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  scheme: active.scheme,
  extra: {
    appFlavor: flavor in byFlavor ? flavor : "customer",
    // Push tokens need the EAS project id (getExpoPushTokenAsync); none yet = push stays off in the app.
    ...(active.easProjectId ? { eas: { projectId: active.easProjectId } } : {}),
  },
  plugins: [
    "expo-router",
    // Plain blue native splash (brandColors.electricBlue, packages/shared/src/brand/tokens.ts); the logo draws in-app
    // afterwards (src/components/splash/SplashAnimation.tsx). No image, so the drawing starts from an empty screen.
    ["expo-splash-screen", { backgroundColor: "#3760F8" }],
    [
      "expo-location",
      {
        locationWhenInUsePermission: active.locationPermission,
      },
    ],
    [
      "expo-image-picker",
      {
        cameraPermission:
          "Norte opens the camera so you can photograph your ID, license, OR/CR and take your verification selfie inside the app. Gallery uploads are not accepted.",
      },
    ],
    // App lock (F1.12, ADR-042). Face ID needs a development build; Expo Go only has fingerprint and PIN.
    ["expo-local-authentication", { faceIDPermission: "Allow Norte to use Face ID to unlock the app." }],
    // Push (F5.6, ADR-032). Expo Go cannot receive remote push; a development build can.
    ["expo-notifications", { icon: "./assets/android-icon-monochrome.png", color: "#3760F8" }],
  ],
  experiments: {
    typedRoutes: true,
  },
  ios: {
    supportsTablet: false,
    bundleIdentifier: active.iosBundleId,
  },
  android: {
    adaptiveIcon: {
      // Electric Blue (brandColors.electricBlue, packages/shared/src/brand/tokens.ts): white mark on blue.
      backgroundColor: "#3760F8",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    package: active.androidPackage,
    ...(googleServicesFile ? { googleServicesFile } : {}),
    predictiveBackGestureEnabled: false,
  },
  web: {
    favicon: "./assets/favicon.png",
  },
});