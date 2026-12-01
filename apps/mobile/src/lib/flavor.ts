import Constants from "expo-constants";

export type AppFlavor = "customer" | "rider";

export function getAppFlavor(): AppFlavor {
  const fromExtra = Constants.expoConfig?.extra?.appFlavor as string | undefined;
  const fromEnv = process.env.EXPO_PUBLIC_APP_FLAVOR;
  const raw = fromExtra ?? fromEnv ?? "customer";
  return raw === "rider" ? "rider" : "customer";
}

export function isRiderFlavor(): boolean {
  return getAppFlavor() === "rider";
}