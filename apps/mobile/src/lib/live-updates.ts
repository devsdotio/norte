import type { RealtimeChannel } from "@supabase/supabase-js";

import { supabase } from "./supabase";

/**
 * Live updates (ADR-067): one private Realtime Broadcast channel per signed-in user, `user:<uid>`, shared by every
 * screen. The database sends ids only (20260112090000): `errand` when one of the user's errands changed, `message`
 * when a chat message they sent or received changed. Screens re-read through their normal selects, so RLS stays the
 * only gate on what anyone sees. `resync` fires on every (re)connect: whatever changed while the line was down is
 * picked up then.
 */
export type LiveEvent = { kind: "errand" | "message"; errandId: string | null } | { kind: "resync" };
export type LiveListener = (event: LiveEvent) => void;

export function userTopic(userId: string): string {
  return `user:${userId}`;
}

/** Reads the errand id out of a Broadcast payload; anything else is null (the screen reloads anyway). */
export function errandIdOf(payload: unknown): string | null {
  const id = (payload as { errand_id?: unknown } | null)?.errand_id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

/** Keep the channel this long after the last screen leaves, so moving between screens doesn't rejoin. */
export const CLOSE_GRACE_MS = 15_000;

const listeners = new Set<LiveListener>();
let channel: RealtimeChannel | null = null;
let channelUser: string | null = null;
let closeTimer: ReturnType<typeof setTimeout> | null = null;
let authWatch: { unsubscribe(): void } | null = null;
// One sync at a time, in order: joins and leaves never interleave.
let queue: Promise<void> = Promise.resolve();

function emit(event: LiveEvent): void {
  for (const listener of [...listeners]) listener(event);
}

/**
 * Leaves the current channel and waits until the client has dropped it. supabase-js hands back a channel that is still
 * leaving when the same topic is asked for again, and adding callbacks to it throws.
 */
async function leave(): Promise<void> {
  const old = channel;
  channel = null;
  channelUser = null;
  if (!old) return;
  await supabase.removeChannel(old);
  const stale = supabase.getChannels().find((c) => c.topic === old.topic);
  if (stale) await supabase.removeChannel(stale);
}

/** Joins `user:<uid>` for whoever is signed in now, or leaves when nobody listens or nobody is signed in. */
async function reconcile(): Promise<void> {
  if (listeners.size === 0) {
    await leave();
    return;
  }
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id ?? null;
  if (userId === channelUser && channel) return;
  await leave();
  if (!userId) return;
  // Private channels are authorised with the user's token (Realtime Authorization).
  await supabase.realtime.setAuth(data.session?.access_token ?? null);
  if (listeners.size === 0) return;
  channelUser = userId;
  channel = supabase
    .channel(userTopic(userId), { config: { private: true } })
    .on("broadcast", { event: "errand" }, ({ payload }) => emit({ kind: "errand", errandId: errandIdOf(payload) }))
    .on("broadcast", { event: "message" }, ({ payload }) => emit({ kind: "message", errandId: errandIdOf(payload) }))
    .subscribe((status) => {
      if (status === "SUBSCRIBED") emit({ kind: "resync" });
    });
}

function sync(): void {
  queue = queue.then(reconcile).catch(() => {
    // A failed join is retried on the next sign-in change or screen; screens also reload on focus.
  });
}

/** Listen to the signed-in user's live updates. Returns the unsubscribe; the channel closes a little after the last one. */
export function subscribeLive(listener: LiveListener): () => void {
  listeners.add(listener);
  if (closeTimer) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
  if (!authWatch) {
    authWatch = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") sync();
    }).data.subscription;
  }
  sync();
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0 || closeTimer) return;
    closeTimer = setTimeout(() => {
      closeTimer = null;
      if (listeners.size > 0) return;
      authWatch?.unsubscribe();
      authWatch = null;
      sync();
    }, CLOSE_GRACE_MS);
  };
}
