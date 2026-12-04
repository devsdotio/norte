import { router } from "expo-router";

import { AppHeader, AppScreen, Card, EmptyState, KitButton, color } from "@/components/kit";

/** Errand history. No history query exists yet, so this is the empty state. */
export default function ActivityScreen() {
  return (
    <AppScreen stickyColor={color.blue} header={<AppHeader tone="blue" eyebrow="Your errands" title="Activity" />}>
      <Card key="empty">
        <EmptyState
          icon="receipt-outline"
          title="No errands yet"
          body="Requests you make show up here with their status and receipt."
          action={
            <KitButton icon="basket-outline" label="Start a Pabili request" onPress={() => router.navigate("/")} />
          }
        />
      </Card>
    </AppScreen>
  );
}
