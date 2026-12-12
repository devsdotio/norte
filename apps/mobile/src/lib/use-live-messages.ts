import { useEffect, useRef } from "react";
import { AppState } from "react-native";

import { supabase } from "./supabase";
import { onPrototypeChat } from "@/prototype/chat";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/** A thread on screen, or everything sent to one person (the unread count). */
export type LiveMessageFilter = { errandId: string } | { recipientId: string };

let nextSubscription = 0;

/** A name of its own per subscription, like `liveErrandsTopic`: reusing a joined channel's name throws. */
export function liveMessagesTopic(key: string, subscription: number): string {
  return `messages:${key}:${subscription}`;
}

/**
 * Calls `onChange` when a watched chat changes (F5.5). Like `useLiveErrands`, Realtime is only a signal: the screen
 * re-reads through the normal select. For a thread the same channel also watches the errand, which closes the chat.
 *
 * It also fires on every (re)connect: what arrived while the line was down is picked up then. Pass `null` to watch
 * nothing (docs/SCALABILITY.md: no idle channels).
 */
export function useLiveMessages(filter: LiveMessageFilter | null, onChange: () => void): void {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });
  const errandId = filter && "errandId" in filter ? filter.errandId : null;
  const recipientId = filter && "recipientId" in filter ? filter.recipientId : null;

  useEffect(() => {
    if (!errandId && !recipientId) return;
    const changed = () => callback.current();
    if (PROTOTYPE_MODE) return onPrototypeChat(changed);

    const key = errandId ? `errand_id=eq.${errandId}` : `recipient_id=eq.${recipientId}`;
    let channel = supabase
      .channel(liveMessagesTopic(key, nextSubscription++))
      .on("postgres_changes", { event: "*", schema: "public", table: "errand_messages", filter: key }, changed);
    if (errandId) {
      channel = channel.on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "errands", filter: `id=eq.${errandId}` },
        changed,
      );
    }
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") changed();
    });
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") changed();
    });
    return () => {
      appState.remove();
      void supabase.removeChannel(channel);
    };
  }, [errandId, recipientId]);
}
