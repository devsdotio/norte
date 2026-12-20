import type { AppSide } from "@norte/shared";

import type { KeyValueStore } from "./encrypted-storage";
import type { ChatThread } from "./errand-chat";

/*
 * The last Messages list read, kept on the phone per account and side, so the list shows at once on a cold start
 * and is then refreshed from the server. It holds message previews, so it is only ever given an encrypted store.
 */

/** More than a list ever shows at once; keeps the stored value small. */
const MAX_THREADS = 50;

const key = (userId: string, side: AppSide) => `norte.chats.${side}.${userId}`;

const str = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";

function isThread(v: unknown): v is ChatThread {
  if (!v || typeof v !== "object") return false;
  const t = v as Record<string, unknown>;
  const last = t.last as Record<string, unknown> | null;
  return (
    str(t.errandId) &&
    str(t.errandKind) &&
    str(t.errandStatus) &&
    strOrNull(t.description) &&
    typeof t.open === "boolean" &&
    strOrNull(t.otherName) &&
    strOrNull(t.lastAt) &&
    typeof t.unread === "number" &&
    (last === null ||
      (typeof last === "object" && strOrNull(last.body) && typeof last.hasPhoto === "boolean" && typeof last.mine === "boolean"))
  );
}

/** The saved list, or null when there is none or it doesn't read back cleanly. Never throws. */
export async function readCachedThreads(store: KeyValueStore, userId: string, side: AppSide): Promise<ChatThread[] | null> {
  try {
    const raw = await store.getItem(key(userId, side));
    if (!raw) return null;
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) && v.every(isThread) ? v : null;
  } catch {
    return null;
  }
}

/** Best effort: a failed write only means the next cold start waits for the network. */
export async function writeCachedThreads(store: KeyValueStore, userId: string, side: AppSide, threads: ChatThread[]): Promise<void> {
  try {
    await store.setItem(key(userId, side), JSON.stringify(threads.slice(0, MAX_THREADS)));
  } catch {
    // Nothing to do.
  }
}
