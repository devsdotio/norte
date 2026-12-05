import { useEffect, useRef } from "react";
import { AppState } from "react-native";

import { supabase } from "./supabase";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/** Which of the user's own errands to watch (F5.6, ADR-032). */
export type LiveErrandFilter =
  | { errandId: string }
  | { customerId: string }
  | { riderId: string };

function filterString(filter: LiveErrandFilter): string {
  if ("errandId" in filter) return `id=eq.${filter.errandId}`;
  if ("customerId" in filter) return `customer_id=eq.${filter.customerId}`;
  return `rider_id=eq.${filter.riderId}`;
}

let nextSubscription = 0;

/**
 * The Realtime channel name for one subscription. supabase-js hands back the
 * existing channel when a name is reused, and adding callbacks to a channel
 * that is already subscribed throws. Two hooks watch the same rider (jobs list
 * and pick alert), and a remounted screen resubscribes before the old channel
 * has left the client (removeChannel waits for the server), so every
 * subscription gets its own number.
 */
export function liveErrandsTopic(filterKey: string, subscription: number): string {
  return `errands:${filterKey}:${subscription}`;
}

/**
 * Calls `onChange` whenever a watched errand changes, and when the app comes
 * back to the foreground (a change may have been missed while it was away).
 *
 * Realtime only says "something changed": the screen reloads the row through
 * the normal select, so RLS and the mapped shape stay the single source.
 * Realtime filters by RLS on the *new* row, so a rider who is removed from an
 * errand (customer cancel, re-pick) gets no event — screens showing a pending
 * pick also poll with `pollMs`.
 *
 * Pass `null` to watch nothing (signed out, no errand yet). One channel per
 * mounted screen, removed on unmount (docs/SCALABILITY.md).
 */
export function useLiveErrands(
  filter: LiveErrandFilter | null,
  onChange: () => void,
  options: { pollMs?: number } = {},
): void {
  // The latest callback, without resubscribing every render.
  const callback = useRef(onChange);
  callback.current = onChange;
  const key = filter ? filterString(filter) : null;
  const { pollMs } = options;

  useEffect(() => {
    if (!key || PROTOTYPE_MODE) return;
    const channel = supabase
      .channel(liveErrandsTopic(key, nextSubscription++))
      .on("postgres_changes", { event: "*", schema: "public", table: "errands", filter: key }, () =>
        callback.current(),
      )
      .subscribe();

    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") callback.current();
    });

    return () => {
      appState.remove();
      void supabase.removeChannel(channel);
    };
  }, [key]);

  useEffect(() => {
    if (!key || !pollMs || PROTOTYPE_MODE) return;
    const timer = setInterval(() => {
      if (AppState.currentState === "active") callback.current();
    }, pollMs);
    return () => clearInterval(timer);
  }, [key, pollMs]);
}
