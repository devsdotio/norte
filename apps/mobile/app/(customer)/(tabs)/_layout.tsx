import { Tabs } from "expo-router";
import { brandColors } from "@norte/shared";

export default function CustomerTabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: brandColors.deepMidnightNavy },
        headerTintColor: brandColors.white,
        tabBarStyle: { backgroundColor: "#0F172A", borderTopColor: "#1E293B" },
        tabBarActiveTintColor: brandColors.tropicalTeal,
        tabBarInactiveTintColor: "#64748B",
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
    </Tabs>
  );
}