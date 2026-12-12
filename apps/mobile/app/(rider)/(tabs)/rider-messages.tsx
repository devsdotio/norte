import { Redirect } from "expo-router";

import { AppHeader, AppScreen, Card, EmptyState } from "@/components/kit";
import { useRiderWork } from "@/features/rider/rider-work";

/** Job chat (F5.5, not built yet): empty state only. */
export default function RiderMessagesScreen() {
  const { area } = useRiderWork();
  if (area !== "home") return <Redirect href={"/(rider)/(tabs)/jobs"} />;
  return (
    <AppScreen header={<AppHeader eyebrow="Chat with your customer" title="Messages" />}>
      <Card key="empty">
        <EmptyState
          icon="chatbubbles-outline"
          title="No messages yet"
          body="Once you accept a job, you can chat with the customer here."
        />
      </Card>
    </AppScreen>
  );
}
