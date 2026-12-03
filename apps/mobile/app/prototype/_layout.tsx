import { Redirect, Stack } from "expo-router";

import { color } from "@/components/kit";

/** UI prototype routes: development builds only, no backend calls. */
export default function PrototypeLayout() {
  if (!__DEV__) {
    return <Redirect href="/" />;
  }
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.background } }} />;
}
