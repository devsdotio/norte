import { RIDER_TRACKING_POLL_MS, type ErrandStatus, type RequestKind } from "@norte/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";

import * as proto from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

import { friendlyError } from "./friendly-errors";
import {
  nextTrackingView,
  parsePositionRows,
  trackingMode,
  type PositionResult,
  type TrackingMode,
  type TrackingView,
} from "./rider-tracking-core";
import { supabase } from "./supabase";

/** F5.3 — the assigned rider's last position on the customer's own errand (`customer_rider_position`). */
export async function fetchRiderPosition(
  errandId: string,
): Promise<{ fix?: { lng: number; lat: number; ageSeconds: number } | null; error?: string }> {
  if (PROTOTYPE_MODE) return proto.fetchRiderPosition(errandId);
  const { data, error } = await supabase.rpc("customer_rider_position", { p_errand_id: errandId });
  if (error) return { error: friendlyError(error.message) };
  return { fix: parsePositionRows(data) };
}

/**
 * The customer's rider on the errand map, polled every 15 s (the rider's send pace; polling, not Realtime:
 * docs/SCALABILITY.md). Asks only while the screen is focused, the app is in the foreground and the rider is on the
 * way; pauses in the background or off screen (asks at once on return), stops on delivered or cancelled, cleans up
 * on unmount. `null` errand: nothing to follow.
 */
export function useRiderPosition(
  errand: { id: string; kind: RequestKind; status: ErrandStatus } | null,
): { view: TrackingView; mode: TrackingMode } {
  const [focused, setFocused] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  // Kept with the errand it belongs to: a different errand starts from loading, nothing of the last rider kept.
  const [held, setHeld] = useState<{ errandId: string; view: TrackingView } | null>(null);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setAppActive(state === "active"));
    return () => sub.remove();
  }, []);

  const errandId = errand?.id ?? null;
  const mode: TrackingMode = errand ? trackingMode({ focused, appActive, kind: errand.kind, status: errand.status }) : "off";

  useEffect(() => {
    if (mode !== "poll" || !errandId) return;
    let cancelled = false;
    let inFlight = false;
    const load = async () => {
      // One ask at a time: a slow answer never stacks a second request behind it.
      if (inFlight) return;
      inFlight = true;
      const result = await fetchRiderPosition(errandId);
      inFlight = false;
      if (cancelled) return;
      const outcome: PositionResult = result.error ? { ok: false } : { ok: true, fix: result.fix ?? null };
      setHeld((prev) => ({
        errandId,
        view: nextTrackingView(prev?.errandId === errandId ? prev.view : { state: "loading" }, outcome, Date.now()),
      }));
    };
    void load();
    const timer = setInterval(() => void load(), RIDER_TRACKING_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [mode, errandId]);

  // Off for good (delivered, cancelled, or not on the way yet): no rider on the map.
  const view: TrackingView = held?.errandId === errandId ? held.view : { state: "loading" };
  const shown: TrackingView = mode === "off" ? { state: "none" } : view;
  return { view: shown, mode };
}
