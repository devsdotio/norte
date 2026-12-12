import { ERRAND_CHAT } from "@norte/shared";
import * as Crypto from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";

import { useAppLockStatus } from "@/lib/app-lock-context";
import { fetchChatMessages, markChatRead, sendChatMessage, type ChatMessage } from "@/lib/errand-chat";
import { haptics } from "@/lib/haptics";
import { enterChat } from "@/lib/open-chat";
import { useLiveMessages } from "@/lib/use-live-messages";

import { mergeMessages, newestUnread, type Outgoing } from "./chat-state";

type Photo = { uri: string; mimeType: string };

/** One errand's chat on screen: its messages, what is still being sent, and older pages. */
export function useChatThread(errandId: string, userId: string, onChanged: () => void) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const focused = useRef(false);
  // Under the app lock nobody is reading; unlocking loads again and marks them read then.
  const locked = useAppLockStatus() === "locked";
  const reads = useRef(0);

  const load = useCallback(async () => {
    const read = ++reads.current;
    const result = await fetchChatMessages(errandId, userId);
    if (read !== reads.current) return;
    if (!result.messages) {
      setError(result.error ?? "We couldn't load the messages.");
      return;
    }
    const page = result.messages;
    setError(null);
    setMessages((shown) => {
      const merged = mergeMessages(shown ?? [], page);
      // First page, or the list started over from it: more may follow.
      if (merged.length === page.length) setHasOlder(page.length >= ERRAND_CHAT.pageSize);
      return merged;
    });
    // Only what someone can actually be reading counts as read.
    const seen = newestUnread(page);
    if (seen !== null && !locked && focused.current && AppState.currentState !== "background") {
      await markChatRead(errandId, seen);
      onChanged();
    }
  }, [errandId, userId, onChanged, locked]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      const leave = enterChat(errandId);
      void load();
      return () => {
        focused.current = false;
        leave();
      };
    }, [errandId, load]),
  );
  useLiveMessages({ errandId }, () => {
    void load();
    onChanged();
  });

  async function loadOlder() {
    const oldest = messages?.[messages.length - 1]?.id;
    if (!hasOlder || loadingOlder || oldest === undefined) return;
    setLoadingOlder(true);
    const result = await fetchChatMessages(errandId, userId, oldest);
    setLoadingOlder(false);
    const page = result.messages;
    if (!page) return;
    setHasOlder(page.length >= ERRAND_CHAT.pageSize);
    setMessages((shown) => mergeMessages(shown ?? [], page));
  }

  async function deliver(item: Outgoing) {
    const result = await sendChatMessage({ errandId, userId, ...item });
    const sent = result.message;
    if (!sent) {
      haptics.error();
      const reason = result.error ?? "We couldn't send that. Please try again.";
      setOutgoing((prev) => prev.map((o) => (o.clientId === item.clientId ? { ...o, error: reason } : o)));
      // It may be refused because the errand just ended.
      onChanged();
      return;
    }
    setMessages((shown) => mergeMessages(shown ?? [], [sent]));
    setOutgoing((prev) => prev.filter((o) => o.clientId !== item.clientId));
    onChanged();
  }

  function send(text: string | null, photo: Photo | null) {
    const item: Outgoing = {
      clientId: Crypto.randomUUID(),
      text,
      photo,
      createdAt: new Date().toISOString(),
      error: null,
    };
    setOutgoing((prev) => [...prev, item]);
    void deliver(item);
  }

  /** The same message again, with the same id: if the first try did arrive, nothing is sent twice. */
  function retry(item: Outgoing) {
    const again = { ...item, error: null };
    setOutgoing((prev) => prev.map((o) => (o.clientId === item.clientId ? again : o)));
    void deliver(again);
  }

  function discard(item: Outgoing) {
    setOutgoing((prev) => prev.filter((o) => o.clientId !== item.clientId));
  }

  return { messages, outgoing, error, load, loadOlder, loadingOlder, send, retry, discard };
}
