/**
 * In-memory stand-in for the errand chat (F5.5), used only in prototype mode. The other person answers after a moment.
 * Follows the errands in ./backend: a chat opens when the rider accepts and closes when the errand ends.
 */
import { checkMessage, isChatOpen, ErrandStatus, ERRAND_CHAT, type AppSide } from "@norte/shared";

import type { ChatMessage, ChatThread } from "@/lib/errand-chat";

import { chatErrands } from "./backend";
import { protoDelay } from "./mode";

const REPLIES: Record<AppSide, string[]> = {
  // What the person on the other end says to a customer / to a rider.
  customer: ["Sige po, noted.", "Nandito na po ako sa store.", "Meron po, kukunin ko na."],
  rider: ["Okay po, salamat!", "Palitan na lang po ng kahit anong brand.", "Sige po, hintayin ko kayo."],
};
const REPLY_MS = 2_500;

const messages: ChatMessage[] = [];
let seq = 1;
let replies = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

export function onPrototypeChat(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const threadOf = (errandId: string) => messages.filter((m) => m.errandId === errandId).sort((a, b) => b.id - a.id);

export async function fetchThreads(side: AppSide): Promise<ChatThread[]> {
  await protoDelay(250);
  return chatErrands(side)
    .map(({ errand, otherName }): ChatThread => {
      const thread = threadOf(errand.id);
      const last = thread[0];
      return {
        errandId: errand.id,
        errandKind: errand.kind,
        errandStatus: errand.status,
        description: errand.description,
        open: isChatOpen(errand.status),
        otherName,
        last: last ? { body: last.body, hasPhoto: last.photoPath !== null, mine: last.mine } : null,
        lastAt: last?.createdAt ?? null,
        unread: thread.filter((m) => !m.mine && !m.readAt).length,
      };
    })
    .filter((t) => t.open || t.last)
    .sort((a, b) => Number(b.open) - Number(a.open) || (b.lastAt ?? "").localeCompare(a.lastAt ?? ""));
}

export async function fetchMessages(errandId: string, beforeId?: number): Promise<ChatMessage[]> {
  await protoDelay(200);
  return threadOf(errandId)
    .filter((m) => beforeId === undefined || m.id < beforeId)
    .slice(0, ERRAND_CHAT.pageSize);
}

function add(message: Omit<ChatMessage, "id" | "createdAt" | "readAt">): ChatMessage {
  const row: ChatMessage = { ...message, id: seq++, createdAt: new Date().toISOString(), readAt: null };
  messages.push(row);
  return row;
}

export async function sendMessage(input: {
  errandId: string;
  clientId: string;
  text: string | null;
  photo: { uri: string; mimeType: string } | null;
}): Promise<{ message?: ChatMessage; error?: string }> {
  await protoDelay(500);
  const sent = messages.find((m) => m.mine && m.clientId === input.clientId);
  if (sent) return { message: sent };
  const side: AppSide = chatErrands("rider").some((e) => e.errand.id === input.errandId) ? "rider" : "customer";
  const errand = chatErrands(side).find((e) => e.errand.id === input.errandId)?.errand;
  if (!errand || !isChatOpen(errand.status)) {
    const ended = errand?.status === ErrandStatus.Delivered || errand?.status === ErrandStatus.Cancelled;
    return {
      error: ended
        ? "This errand has ended, so the chat is closed."
        : "You can message each other once the rider accepts.",
    };
  }
  const checked = checkMessage(input.text ?? "", input.photo !== null);
  if (checked.error !== undefined) return { error: checked.error };

  const message = add({
    errandId: input.errandId,
    clientId: input.clientId,
    mine: true,
    body: checked.text,
    photoPath: input.photo?.uri ?? null,
  });
  setTimeout(() => {
    for (const m of messages) if (m.errandId === input.errandId && m.mine) m.readAt ??= new Date().toISOString();
    const lines = REPLIES[side];
    add({
      errandId: input.errandId,
      clientId: `reply-${replies}`,
      mine: false,
      body: lines[replies++ % lines.length]!,
      photoPath: null,
    });
    changed();
  }, REPLY_MS);
  return { message: { ...message } };
}

export async function markRead(errandId: string, upToId: number): Promise<void> {
  const unread = messages.filter((m) => m.errandId === errandId && !m.mine && !m.readAt && m.id <= upToId);
  if (unread.length === 0) return;
  for (const m of unread) m.readAt = new Date().toISOString();
  changed();
}

export async function reportMessage(): Promise<{ error?: string }> {
  await protoDelay(300);
  return {};
}

export async function photoUrl(path: string): Promise<{ url?: string; error?: string }> {
  return /^(https?|file|blob|data):/.test(path) ? { url: path } : { error: "Photos aren't stored in the prototype." };
}
