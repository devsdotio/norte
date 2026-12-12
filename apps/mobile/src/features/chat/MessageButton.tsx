import { useEffect } from "react";

import { KitButton } from "@/components/kit";

import { useOptionalChats } from "./chat-context";
import { openChat } from "./chat-nav";

/** "Message your rider" on an errand whose chat is open, with how many messages are waiting to be read. */
export function MessageButton({ errandId }: { errandId: string }) {
  const chats = useOptionalChats();
  const reload = chats?.reload;

  // The chat opened (the rider just accepted) or closed (the errand ended) since the list was read.
  useEffect(() => {
    if (!reload) return;
    void reload();
    return () => void reload();
  }, [reload, errandId]);

  // Sample screens have no chat.
  if (!chats) return null;
  const { side, threads } = chats;
  const unread = threads?.find((t) => t.errandId === errandId)?.unread ?? 0;
  return (
    <KitButton
      variant="outline"
      icon={unread > 0 ? "chatbubble-ellipses" : "chatbubble-ellipses-outline"}
      label={side === "rider" ? "Message customer" : "Message your rider"}
      trailing={unread > 0 ? `${unread} new` : undefined}
      onPress={() => openChat(side, errandId)}
    />
  );
}
