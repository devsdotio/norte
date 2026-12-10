import { AppState } from "react-native";
import {
  NEARBY_PREVIEW_REFRESH_MS,
  PHASE1_BOGO,
  summarizeNearbyRiders,
  type NearbyRiderCell,
  type NearbyRiderSummary,
} from "@norte/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

import { PROTOTYPE_MODE, protoDelay } from "@/prototype/mode";

import { friendlyError } from "./friendly-errors";
import { supabase } from "./supabase";

/** Riders online around a point, as ~250 m cells with counts and no ids (`nearby_riders_preview`). */
export async function fetchNearbyRiderCells(point: {
  lng: number;
  lat: number;
}): Promise<{ cells?: NearbyRiderCell[]; total?: number; error?: string }> {
  if (PROTOTYPE_MODE) {
    await protoDelay(500);
    // A few made-up cells around the point, so the map looks alive in the mock-up.
    const g = 0.00225;
    const cells = [
      { dx: 2, dy: 1, riders: 2 },
      { dx: -3, dy: 2, riders: 1 },
      { dx: 1, dy: -3, riders: 1 },
      { dx: -2, dy: -1, riders: 3 },
    ].map((c) => ({
      lng: Math.round(point.lng / g + c.dx) * g,
      lat: Math.round(point.lat / g + c.dy) * g,
      riders: c.riders,
    }));
    // Same rule as the server: only cells with 2+ riders are drawn; the total counts everyone.
    return {
      cells: cells.filter((c) => c.riders >= 2),
      total: cells.reduce((sum, c) => sum + c.riders, 0),
    };
  }
  const { data, error } = await supabase.rpc("nearby_riders_preview", {
    p_zone_slug: PHASE1_BOGO.zoneSlug,
    p_lng: point.lng,
    p_lat: point.lat,
  });
  if (error) return { error: friendlyError(error.message) };
  const rows = (data ?? []) as { lng: number | null; lat: number | null; riders: number; total: number }[];
  return {
    // A row without a position only carries the total.
    cells: rows
      .filter((r) => r.lng != null && r.lat != null)
      .map((r) => ({ lng: Number(r.lng), lat: Number(r.lat), riders: Number(r.riders) })),
    total: rows.length > 0 ? Number(rows[0]?.total ?? 0) : 0,
  };
}

/**
 * Nearby riders for the Home map, read on focus and every 30 s while Home is on screen (polling, not Realtime:
 * SCALABILITY.md). `null` until the first answer; a failed refresh keeps the last good one.
 */
export function useNearbyRiders(point: { lng: number; lat: number }): {
  summary: NearbyRiderSummary | null;
  error: boolean;
} {
  const [summary, setSummary] = useState<NearbyRiderSummary | null>(null);
  const [error, setError] = useState(false);
  const { lng, lat } = point;

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const load = async () => {
        const result = await fetchNearbyRiderCells({ lng, lat });
        if (cancelled) return;
        if (result.cells) {
          setSummary(summarizeNearbyRiders(result.cells, result.total));
          setError(false);
        } else {
          setError(true);
        }
      };
      void load();
      // Polls while Home is open, but not while the app is in the background (no point, and it saves data);
      // coming back loads at once, so the map is never showing an old picture.
      let timer: ReturnType<typeof setInterval> | null = setInterval(() => void load(), NEARBY_PREVIEW_REFRESH_MS);
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") {
          void load();
          if (!timer) timer = setInterval(() => void load(), NEARBY_PREVIEW_REFRESH_MS);
        } else if (timer) {
          clearInterval(timer);
          timer = null;
        }
      });
      return () => {
        cancelled = true;
        if (timer) clearInterval(timer);
        sub.remove();
      };
    }, [lng, lat]),
  );

  return { summary, error };
}
