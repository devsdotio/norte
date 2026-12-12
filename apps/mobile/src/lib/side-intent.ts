import AsyncStorage from "@react-native-async-storage/async-storage";
import type { AppSide } from "@norte/shared";

import type { KeyValueStore } from "./encrypted-storage";
import type { Standing } from "./side-state";
import { switchSide, type SwitchDeps } from "./side-switch";

/**
 * The welcome screen's choice, "order" (customer) or "ride" (rider), kept on the phone (F1.14, ADR-044). It says which
 * side the next sign-in opens. While someone is signed in it follows the side they are on, so it is never stale.
 * Null = never asked on this phone. A read error counts as null and a write error is swallowed: nobody gets stuck.
 */
export type Intent = AppSide | null | "loading";

const KEY = "norte.intent";

export function createIntentStore(store: KeyValueStore) {
  return {
    async get(): Promise<AppSide | null> {
      try {
        const v = await store.getItem(KEY);
        return v === "customer" || v === "rider" ? v : null;
      } catch {
        return null;
      }
    },
    async set(side: AppSide): Promise<void> {
      try {
        await store.setItem(KEY, side);
      } catch {
        // The choice still holds until the app closes.
      }
    },
  };
}

export const intentStore = createIntentStore(AsyncStorage);

/**
 * What the choice does as a session starts, once per session:
 * - "wait": something it needs is still loading, or the standing must be read again first (the entry offers a retry);
 * - "keep": nothing; the account and the remembered side decide (ADR-043);
 * - "start_rider": no rider row yet, so registration starts (or carries on after a restart);
 * - "ride" / "order": a rider who just signed in and chose that side.
 * `fresh` = signed in by code just now, not an app restart.
 */
export type SessionPlan = "wait" | "keep" | "start_rider" | "ride" | "order";

export function sessionPlan(s: {
  fresh: boolean;
  intent: Intent;
  standing: Standing;
  rememberedSide: AppSide | null | "loading";
}): SessionPlan {
  if (s.intent === "loading" || s.standing === "loading" || s.rememberedSide === "loading") return "wait";
  if (s.standing === "unknown") return s.rememberedSide === null ? "wait" : "keep";
  // With no rider row, "ride" holds across restarts: it only stays saved until they register or switch to ordering.
  if (s.standing === null) return s.intent === "rider" ? "start_rider" : "keep";
  if (!s.fresh || s.intent === null) return "keep";
  return s.intent === "rider" ? "ride" : "order";
}

/**
 * A rider who signed in to order: the same checks as "Switch to ordering", without the question (they just chose it).
 * Returns the side to open: "rider" when an active job, or a check that failed, refuses it; `tell` says why.
 */
export async function openOrdering(
  deps: Pick<SwitchDeps, "fetchOwnRiderPresence" | "fetchActiveErrands" | "setRiderOnline" | "tell">,
): Promise<AppSide> {
  const result = await switchSide("customer", {
    ...deps,
    source: "account",
    canRide: true,
    confirm: async () => true,
    setSide: async () => {},
    startRider: async () => {},
    replace: () => {},
  });
  return result === "switched" ? "customer" : "rider";
}

/** The choice to save now, or null for no change. Only once the session is settled, or it would erase the choice. */
export function intentToSave(s: { side: AppSide | null; settled: boolean; intent: Intent }): AppSide | null {
  return s.settled && s.side !== null && s.side !== s.intent ? s.side : null;
}
