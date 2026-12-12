import { Redirect, Tabs, type Href } from "expo-router";
import type { BottomTabBarProps } from "expo-router/tabs";
import { View } from "react-native";

import { FloatingTabBar, color, type TabItem } from "@/components/kit";
import { useChats } from "@/features/chat/chat-context";
import { openPicks } from "@/features/rider/home-state";
import { OnlineButton } from "@/features/rider/OnlineButton";
import { RiderWorkProvider, useRiderWork } from "@/features/rider/rider-work";
import { useAuth } from "@/lib/auth-context";
import { useNow } from "@/lib/use-now";

/**
 * Order here is the order in the bar; the Online button sits in the middle. Messages and Account carry the side in
 * their name because the customer tabs already own "/messages" and "/account".
 */
const TABS: Record<string, TabItem> = {
  home: { label: "Home", icon: "home-outline", iconActive: "home" },
  jobs: { label: "Jobs", icon: "flash-outline", iconActive: "flash" },
  "rider-messages": { label: "Messages", icon: "chatbubbles-outline", iconActive: "chatbubbles" },
  "rider-account": { label: "Account", icon: "person-outline", iconActive: "person" },
};

/** Not approved any more, but still finishing a job: nothing that brings new work. */
const FINISHING_TABS: Record<string, TabItem> = {
  jobs: TABS.jobs!,
  "rider-account": TABS["rider-account"]!,
};

function RiderTabBar(props: BottomTabBarProps) {
  const { area, incoming } = useRiderWork();
  const { unread } = useChats();
  const now = useNow((incoming ?? []).length > 0);
  const waiting = openPicks(incoming, now).length;
  const finishing = area === "jobs";
  return (
    <FloatingTabBar
      {...props}
      items={finishing ? FINISHING_TABS : TABS}
      centerAction={finishing ? undefined : <OnlineButton />}
      counts={{
        jobs: { value: waiting, label: `${waiting} waiting for you` },
        "rider-messages": { value: unread, label: `${unread} new` },
      }}
    />
  );
}

function RiderTabs() {
  const { area, unreadable } = useRiderWork();

  // The gate works out where this account belongs, and can try again.
  if (unreadable || area === "register") return <Redirect href="/(rider)/gate" />;
  if (area === "review") return <Redirect href={"/(rider)/onboarding/review" as Href} />;
  if (area === null) return <View style={{ flex: 1, backgroundColor: color.background }} />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: color.background },
        animation: "fade",
        freezeOnBlur: true,
      }}
      tabBar={(props) => <RiderTabBar {...props} />}
    >
      {Object.entries(TABS).map(([name, item]) => (
        <Tabs.Screen key={name} name={name} options={{ title: item.label }} />
      ))}
    </Tabs>
  );
}

export default function RiderTabsLayout() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <RiderWorkProvider key={user.id} userId={user.id}>
      <RiderTabs />
    </RiderWorkProvider>
  );
}
