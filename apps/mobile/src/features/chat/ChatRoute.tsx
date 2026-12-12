import { Redirect, useLocalSearchParams, type Href } from "expo-router";

import { useAuth } from "@/lib/auth-context";

import { useChats } from "./chat-context";
import { ChatThread } from "./ChatThread";

/** The screen behind /chat (customer) and /job-chat (rider): `?errand=ID`. */
export function ChatRoute() {
  const { user } = useAuth();
  const { side } = useChats();
  const { errand } = useLocalSearchParams<{ errand?: string | string[] }>();
  const errandId = Array.isArray(errand) ? errand[0] : errand;
  if (!user) return null;
  if (!errandId) {
    return <Redirect href={(side === "rider" ? "/(rider)/(tabs)/rider-messages" : "/(customer)/(tabs)/messages") as Href} />;
  }
  return <ChatThread key={errandId} errandId={errandId} userId={user.id} />;
}
