import { Tabs } from "expo-router";
import { useState } from "react";

import { FloatingTabBar, color, type TabItem } from "@/components/kit";
import { useChats } from "@/features/chat/chat-context";
import { ServicesSheet } from "@/features/customer/ServicesSheet";
import { WelcomeGiftHost } from "@/features/customer/WelcomeGift";

/** Order here is the order in the bar; "services" is the raised centre button, which opens a sheet over the current tab. */
const TABS: Record<string, TabItem> = {
  index: { label: "Home", icon: "home-outline", iconActive: "home" },
  activity: {
    label: "Activity",
    icon: "receipt-outline",
    iconActive: "receipt",
  },
  services: { label: "Services", icon: "grid-outline", iconActive: "grid" },
  messages: {
    label: "Messages",
    icon: "chatbubbles-outline",
    iconActive: "chatbubbles",
  },
  account: { label: "Account", icon: "person-outline", iconActive: "person" },
};

export default function CustomerTabsLayout() {
  const { unread } = useChats();
  const [servicesOpen, setServicesOpen] = useState(false);
  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: color.background },
          // Quick crossfade between tabs; tabs you left stop re-rendering.
          animation: "fade",
          freezeOnBlur: true,
        }}
        tabBar={(props) => (
          <FloatingTabBar
            {...props}
            items={TABS}
            center="services"
            counts={{ messages: { value: unread, label: `${unread} new` } }}
          />
        )}
      >
        {Object.entries(TABS).map(([name, item]) => (
          <Tabs.Screen
            key={name}
            name={name}
            options={{ title: item.label }}
            listeners={
              name === "services"
                ? {
                    tabPress: (e) => {
                      e.preventDefault();
                      setServicesOpen(true);
                    },
                  }
                : undefined
            }
          />
        ))}
      </Tabs>
      <ServicesSheet visible={servicesOpen} onClose={() => setServicesOpen(false)} />
      <WelcomeGiftHost />
    </>
  );
}
