import { useEffect, useRef } from "react";
import { AppState } from "react-native";

import { subscribeLive, type LiveEvent } from "./live-updates";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/** Which of the user's own errands to watch (F5.6, ADR-032). */
export type LiveErrandFilter =
  | { errandId: string }
  | { customerId: string }
  | { riderId: string };

function filterString(filter: LiveErrandFilter): string {
  if ("errandId" in filter) return `errand:${filter.errandId}`;
  if ("customerId" in filter) return `customer:${filter.customerId}`;
  return `rider:${filter.riderId}`;
}

/**
 * Whether a live event concerns this screen. Events arrive on the signed-in user's own topic (`user:<uid>`), so
 * every errand event is one of theirs: the customer's or rider's lists take them all, one errand's screen only its own.
 * A reconnect (`resync`) always counts: something may have changed while the line was down.
 */
export function errandEventMatches(filter: LiveErrandFilter, event: LiveEvent): boolean {
  if (event.kind === "resync") return true;
  if (event.kind !== "errand") return false;
  return "errandId" in filter ? event.errandId === filter.errandId : true;
}

/**
 * Calls `onChange` whenever a watched errand changes, on every (re)connect, and when the app comes back to the
 * foreground (a change may have been missed while it was away).
 *
 * Live updates are only a signal: the screen reloads the row through the normal select, so RLS and the mapped shape
 * stay the single source. They come through the user's private Broadcast channel (`live-updates.ts`, ADR-067); the
 * database also tells a rider when an errand is taken from them (customer cancel, re-pick). Screens showing a
 * pending pick still poll with `pollMs` as a safety net.
 *
 * Pass `null` to watch nothing (signed out, no errand yet).
 */
export function useLiveErrands(
  filter: LiveErrandFilter | null,
  onChange: () => void,
  options: { pollMs?: number } = {},
): void {
  // The latest callback and filter, without resubscribing every render.
  const callback = useRef(onChange);
  callback.current = onChange;
  const filterRef = useRef(filter);
  useEffect(() => {
    filterRef.current = filter;
  });
  const key = filter ? filterString(filter) : null;
  const { pollMs } = options;

  useEffect(() => {
    if (!key || PROTOTYPE_MODE) return;
    const stop = subscribeLive((event) => {
      const current = filterRef.current;
      if (current && errandEventMatches(current, event)) callback.current();
    });

    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") callback.current();
    });

    return () => {
      appState.remove();
      stop();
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
