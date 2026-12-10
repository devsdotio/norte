import { AppHeader, AppScreen, Card, EmptyState, color } from "@/components/kit";

/** Trip chat (F5.5, not built yet): empty state only. */
export default function MessagesScreen() {
  return (
    <AppScreen stickyColor={color.blue} header={<AppHeader tone="blue" eyebrow="Chat with your rider" title="Messages" />}>
      <Card key="empty">
        <EmptyState
          icon="chatbubbles-outline"
          title="No messages yet"
          body="Once a rider confirms your errand, you can chat with them here."
        />
      </Card>
    </AppScreen>
  );
}
