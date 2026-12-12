import { ERRAND_CHAT } from "@norte/shared";

import type { ChatMessage } from "@/lib/errand-chat";

/** A message written on this phone that the server hasn't confirmed yet. */
export type Outgoing = {
  clientId: string;
  text: string | null;
  photo: { uri: string; mimeType: string } | null;
  createdAt: string;
  /** Null while sending. */
  error: string | null;
};

/**
 * Adds a freshly read page to what is on screen, newest first. The newer copy of a message wins (it may have been read
 * since). If the newest page doesn't reach what was already shown, older messages are dropped rather than shown with
 * a hole between them; scrolling up loads them again.
 */
export function mergeMessages(shown: readonly ChatMessage[], page: readonly ChatMessage[]): ChatMessage[] {
  const newestShown = shown[0]?.id;
  const oldestInPage = page[page.length - 1]?.id;
  const hole =
    newestShown !== undefined &&
    oldestInPage !== undefined &&
    page.length >= ERRAND_CHAT.pageSize &&
    oldestInPage > newestShown;
  const byId = new Map<number, ChatMessage>();
  for (const message of hole ? page : [...shown, ...page]) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => b.id - a.id);
}

/** What was written here and isn't among the server's messages yet. */
export function stillSending(outgoing: readonly Outgoing[], messages: readonly ChatMessage[]): Outgoing[] {
  const arrived = new Set(messages.filter((m) => m.mine).map((m) => m.clientId));
  return outgoing.filter((o) => !arrived.has(o.clientId));
}

export type ChatItem =
  | { type: "message"; key: string; message: ChatMessage }
  | { type: "outgoing"; key: string; outgoing: Outgoing }
  | { type: "day"; key: string; label: string };

const MANILA = "Asia/Manila";
const dayKey = (at: Date) => at.toLocaleDateString("en-CA", { timeZone: MANILA });

export function dayLabel(iso: string, now: Date): string {
  const at = new Date(iso);
  const key = dayKey(at);
  if (key === dayKey(now)) return "Today";
  if (key === dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000))) return "Yesterday";
  return at.toLocaleDateString("en-PH", { timeZone: MANILA, month: "short", day: "numeric", year: "numeric" });
}

export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-PH", { timeZone: MANILA, hour: "numeric", minute: "2-digit" });
}

/** The thread as an upside-down list (newest first), with a day above each day's first message. */
export function chatItems(messages: readonly ChatMessage[], outgoing: readonly Outgoing[], now: Date): ChatItem[] {
  const items: ChatItem[] = stillSending(outgoing, messages)
    .map((o): ChatItem => ({ type: "outgoing", key: o.clientId, outgoing: o }))
    .reverse();
  messages.forEach((message, i) => {
    // The same key as its unsent copy, so a bubble stays in place when it is confirmed.
    items.push({ type: "message", key: message.mine ? message.clientId : `m${message.id}`, message });
    const older = messages[i + 1];
    const day = dayKey(new Date(message.createdAt));
    if (!older || dayKey(new Date(older.createdAt)) !== day) {
      items.push({ type: "day", key: `day-${day}`, label: dayLabel(message.createdAt, now) });
    }
  });
  return items;
}

/** The newest message from the other person that hasn't been marked read, or null. */
export function newestUnread(messages: readonly ChatMessage[]): number | null {
  return messages.find((m) => !m.mine && !m.readAt)?.id ?? null;
}

/** The last message of mine the other person has seen; "Seen" goes under that one only. */
export function lastSeen(messages: readonly ChatMessage[]): number | null {
  return messages.find((m) => m.mine && m.readAt)?.id ?? null;
}
