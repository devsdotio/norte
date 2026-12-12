import { Redirect } from "expo-router";

import { ChatList } from "@/features/chat/ChatList";
import { useRiderWork } from "@/features/rider/rider-work";

/** Job chats (F5.5). A rider only finishing a job has no Messages tab; the job has a Message button. */
export default function RiderMessagesScreen() {
  const { area } = useRiderWork();
  if (area !== "home") return <Redirect href={"/(rider)/(tabs)/jobs"} />;
  return <ChatList />;
}
