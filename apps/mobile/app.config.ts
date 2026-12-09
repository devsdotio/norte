import type { ExpoConfig, ConfigContext } from "expo/config";

type AppFlavor = "customer" | "rider";

const flavor = (process.env.EXPO_PUBLIC_APP_FLAVOR ?? "customer") as AppFlavor;

const byFlavor = {
  customer: {
    name: "Norte",
    slug: "norte-customer",
    scheme: "norte-customer",
    iosBundleId: "com.norte.customer",
    androidPackage: "com.norte.customer",
    locationPermission:
      "Norte uses your location to fill in your barangay and to find riders near you. It is read only when you tap to use it.",
  },
  rider: {
    name: "Norte Rider",
    slug: "norte-rider",
    scheme: "norte-rider",
    iosBundleId: "com.norte.rider",
    androidPackage: "com.norte.rider",
    locationPermission:
      "Norte shares your location only while you are online so customers can pick a nearby rider. Location stops updating when you go offline.",
  },
} as const;

const active =
  flavor in byFlavor ? byFlavor[flavor as keyof typeof byFlavor] : byFlavor.customer;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: active.name,
  slug: active.slug,
  version: "0.0.1",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  scheme: active.scheme,
  extra: {
    appFlavor: flavor in byFlavor ? flavor : "customer",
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
    predictiveBackGestureEnabled: false,
  },
  web: {
    favicon: "./assets/favicon.png",
  },
});