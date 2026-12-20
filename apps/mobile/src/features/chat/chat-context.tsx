import type { AppSide } from "@norte/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";

import { useAuth } from "@/lib/auth-context";
import { readCachedThreads, writeCachedThreads } from "@/lib/chat-threads-cache";
import { createEncryptedStorage } from "@/lib/encrypted-storage";
import { fetchChatThreads, type ChatThread } from "@/lib/errand-chat";
import { onPushArrived } from "@/lib/open-chat";
import { useLiveMessages } from "@/lib/use-live-messages";

type Chats = {
  side: AppSide;
  /** Null until first read. */
  threads: ChatThread[] | null;
  error: string | null;
  /** Messages not read yet, over every thread on this side. */
  unread: number;
  reload: () => Promise<void>;
};

const ChatContext = createContext<Chats | null>(null);

export function useOptionalChats(): Chats | null {
  return useContext(ChatContext);
}

export function useChats(): Chats {
  const chats = useOptionalChats();
  if (!chats) throw new Error("useChats needs ChatProvider (the customer or rider layout)");
  return chats;
}

/** The list kept on the phone between launches. Encrypted only: web has no SecureStore, so web keeps none. */
const cache = Platform.OS === "web" ? null : createEncryptedStorage();

/** What was read, and for whom: another account never sees it. */
type Read = { userId: string; threads: ChatThread[] | null; error: string | null };

/**
 * The one reader of a side's chats (F5.5): the Messages list, the unread count on the tab, and the Message buttons.
 * Listens live only while a chat is open, so a customer with nothing on the way holds no channel (SCALABILITY.md).
 */
export function ChatProvider({ side, children }: { side: AppSide; children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [last, setLast] = useState<Read | null>(null);
  const reads = useRef(0);

  const reload = useCallback(async () => {
    if (!userId) return;
    const read = ++reads.current;
    const result = await fetchChatThreads(side);
    // A newer read is on its way or already shown.
    if (read !== reads.current) return;
    const { threads } = result;
    if (threads && cache) void writeCachedThreads(cache, userId, side, threads);
    setLast((prev) =>
      threads
        ? { userId, threads, error: null }
        : {
            userId,
            // What was read before stays on screen.
            threads: prev?.userId === userId ? prev.threads : null,
            error: result.error ?? "We couldn't load your messages.",
          },
    );
  }, [side, userId]);

  // Cold start: the last list kept on the phone shows at once, unless the server answered first.
  useEffect(() => {
    if (!cache || !userId) return;
    let live = true;
    void readCachedThreads(cache, userId, side).then((cached) => {
      if (!live || !cached) return;
      setLast((prev) => (prev?.userId === userId ? prev : { userId, threads: cached, error: null }));
    });
    return () => {
      live = false;
    };
  }, [side, userId]);

  useEffect(() => {
    void Promise.resolve().then(reload);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void reload();
    });
    // A rider's accept opens a chat no screen here may be watching for.
    const offPush = onPushArrived(() => void reload());
    return () => {
      sub.remove();
      offPush();
    };
  }, [reload]);

  const mine = last !== null && last.userId === userId ? last : null;
  const threads = mine?.threads ?? null;
  const error = mine?.error ?? null;
  const anyOpen = (threads ?? []).some((t) => t.open);
  useLiveMessages(anyOpen && userId ? { recipientId: userId } : null, () => void reload());

  const value = useMemo<Chats>(
    () => ({
      side,
      threads,
      error,
      unread: (threads ?? []).reduce((sum, t) => sum + t.unread, 0),
      reload,
    }),
    [side, threads, error, reload],
  );
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}
