import { useEffect, useRef } from "react";
import { AppState } from "react-native";

import { subscribeLive, type LiveEvent } from "./live-updates";
import { onPrototypeChat } from "@/prototype/chat";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/** A thread on screen, or everything sent to one person (the unread count). */
export type LiveMessageFilter = { errandId: string } | { recipientId: string };

/**
 * Whether a live event concerns this chat. A thread takes its own messages and its errand's changes (which close the
 * chat); the unread count takes every message event. A reconnect (`resync`) always counts.
 */
export function messageEventMatches(filter: LiveMessageFilter, event: LiveEvent): boolean {
  if (event.kind === "resync") return true;
  if ("errandId" in filter) return event.errandId === filter.errandId;
  return event.kind === "message";
}

/**
 * Calls `onChange` when a watched chat changes (F5.5). Like `useLiveErrands`, a live update is only a signal: the
 * screen re-reads through the normal select. Updates come through the user's private Broadcast channel
 * (`live-updates.ts`, ADR-067). It also fires on every (re)connect and when the app returns to the foreground.
 * Pass `null` to watch nothing.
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

    const watch: LiveMessageFilter = errandId ? { errandId } : { recipientId: recipientId as string };
    const stop = subscribeLive((event) => {
      if (messageEventMatches(watch, event)) changed();
    });
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") changed();
    });
    return () => {
      appState.remove();
      stop();
    };
  }, [errandId, recipientId]);
}
