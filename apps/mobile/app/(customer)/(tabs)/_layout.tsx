import { Tabs } from "expo-router";
import { brandColors } from "@norte/shared";

export default function CustomerTabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: brandColors.midnightInk },
        headerTintColor: brandColors.white,
        tabBarStyle: { backgroundColor: brandColors.midnightInk, borderTopColor: "#1E293B" },
        tabBarActiveTintColor: brandColors.voltLime,
        tabBarInactiveTintColor: "#64748B",
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
    </Tabs>
  );
}