import { router, type Href } from "expo-router";

import { AppHeader, AppScreen, Card, ListRow, Notice, Section } from "@/components/kit";

const SCREENS: { href: string; icon: React.ComponentProps<typeof ListRow>["icon"]; label: string; detail: string }[] = [
  { href: "/prototype/customer", icon: "bag-handle-outline", label: "Customer home", detail: "Create a request → pick a rider → live tracker" },
  { href: "/prototype/rider", icon: "speedometer-outline", label: "Rider home", detail: "Go online, cash on hand, services" },
  { href: "/prototype/jobs", icon: "flash-outline", label: "Rider jobs", detail: "Countdown, accept, receipt, cash at the door" },
  { href: "/onboarding/tier", icon: "id-card-outline", label: "Rider registration", detail: "Tier → profile → documents → unit → review" },
  { href: "/phone", icon: "log-in-outline", label: "Sign in", detail: "Phone number and OTP screens" },
];

/** Index of the UI prototype screens (sample data, no backend). */
export default function PrototypeIndex() {
  return (
    <AppScreen header={<AppHeader eyebrow="Norte · UI prototype" title="Screens" />}>
      <Notice key="note" tone="info">
        Sample data only. Nothing here is saved or sent to the server.
      </Notice>
      <Section key="list" title="Walk through">
        <Card flush>
          {SCREENS.map((s, i) => (
            <ListRow
              key={s.href}
              icon={s.icon}
              iconTone="coral"
              label={s.label}
              detail={s.detail}
              divider={i < SCREENS.length - 1}
              onPress={() => router.push(s.href as Href)}
            />
          ))}
        </Card>
      </Section>
    </AppScreen>
  );
}
