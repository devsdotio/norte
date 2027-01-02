import type { ExpoConfig, ConfigContext } from "expo/config";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { withAndroidManifest } from "expo/config-plugins";
import { withSentry } from "@sentry/react-native/expo";

/** From `eas init` on slug `norte` (README → "Push notifications"). Empty = no EAS project yet. */
const easProjectId = "448754fa-3529-4892-9efd-b5f04c617dc2";

/**
 * Firebase config for FCM (push, F5.6). Holds public identifiers only (Expo docs: safe to commit); the FCM
 * service-account key is a secret and goes to EAS (`eas credentials`), never into the repo. Until the file is
 * added, builds are made without it and the app simply gets no push token.
 */
/**
 * Google Maps key for the native Android map (amended ADR-035). Restricted in Google Cloud to package `com.norte` and
 * the build's signing fingerprint, Maps SDK for Android only. Set as an EAS environment variable, never committed.
 * Without it the build keeps the OpenFreeMap WebView map, so a build with no key still has a working map.
 */
const googleMapsAndroidApiKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim() || undefined;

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

/**
 * Crash reporting (Sentry, ADR-058): release builds upload source maps to `norte-wv/norte-mobile` so stack traces
 * read as source. The upload authenticates with SENTRY_AUTH_TOKEN, an EAS secret (README → Crash reporting).
 */
function withSentryUploads(cfg: ExpoConfig): ExpoConfig {
  return withSentry(cfg, { url: "https://sentry.io/", organization: "norte-wv", project: "norte-mobile" });
}

export default ({ config }: ConfigContext): ExpoConfig => withSentryUploads(withE2eCleartext({
  ...config,
  name: "Norte",
  slug: "norte",
  // Expo account that owns the EAS project.
  owner: "rrndxx",
  // Bump this for every store build that changes native code (a new native module, permission or SDK): with the
  // appVersion policy below, over-the-air updates only reach builds with the same version.
  version: "0.0.1",
  // EAS Update (values from `eas update:configure`): JS-only fixes reach installed builds without a store release.
  updates: { url: `https://u.expo.dev/${easProjectId}` },
  runtimeVersion: { policy: "appVersion" },
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  scheme: "norte",
  extra: {
    // Push tokens need the EAS project id (getExpoPushTokenAsync); none yet = push stays off in the app.
    ...(easProjectId ? { eas: { projectId: easProjectId } } : {}),
    // Tells the app the build has a Google Maps key (src/features/map/NorteMap.tsx); the key itself is not exposed here.
    googleMapsAndroid: googleMapsAndroidApiKey != null,
  },
  plugins: [
    "expo-router",
    // Plain blue native splash (brandColors.electricBlue, packages/shared/src/brand/tokens.ts); the logo draws in-app
    // afterwards (src/components/splash/SplashAnimation.tsx). No image, so the drawing starts from an empty screen.
    ["expo-splash-screen", { backgroundColor: "#3760F8" }],
    [
      "expo-location",
      {
        locationWhenInUsePermission:
          "Norte uses your location to fill in your barangay and find riders near you, and, while you are online as a rider, so customers can pick you.",
        // F5.3: Android riders who allow "all the time" stay visible while online with Norte closed (foreground service
        // with a notification). iOS stays foreground-only for the pilot (decided 2026-12-25).
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
        isIosBackgroundLocationEnabled: false,
      },
    ],
    [
      "expo-image-picker",
      {
        cameraPermission:
          "Norte opens the camera so you can photograph your ID, license, OR/CR and take your verification selfie inside the app. Gallery uploads are not accepted.",
        // Norte never records video: without this the plugin asks Android for the microphone.
        microphonePermission: false,
      },
    ],
    // App lock (F1.12, ADR-042). Face ID needs a development build; Expo Go only has fingerprint and PIN.
    ["expo-local-authentication", { faceIDPermission: "Allow Norte to use Face ID to unlock the app." }],
    // Push (F5.6, ADR-032). Expo Go cannot receive remote push; a development build can.
    ["expo-notifications", { icon: "./assets/android-icon-monochrome.png", color: "#3760F8" }],
    // Native map (amended ADR-035). iOS uses Apple Maps, so no iOS key.
    ["react-native-maps", googleMapsAndroidApiKey ? { androidGoogleMapsApiKey: googleMapsAndroidApiKey } : {}],
  ],
  experiments: {
    typedRoutes: true,
  },
  ios: {
    supportsTablet: false,
    bundleIdentifier: "com.norte",
  },
  android: {
    adaptiveIcon: {
      // Electric Blue (brandColors.electricBlue, packages/shared/src/brand/tokens.ts): white mark on blue.
      backgroundColor: "#3760F8",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    package: "com.norte",
    // Order history and saved caches stay on the phone, never in a cloud backup (the session could not be restored anyway).
    allowBackup: false,
    ...(googleServicesFile ? { googleServicesFile } : {}),
    predictiveBackGestureEnabled: false,
  },
  web: {
    favicon: "./assets/favicon.png",
  },
}));
