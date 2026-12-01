import { PHASE1_BOGO } from "@norte/shared";
import { useEffect, useRef } from "react";

import { pushRiderLocation } from "./rider-presence";
import { readRiderGps } from "./rider-location";

/** Foreground GPS refresh while online (pilot: no background task). */
export function useRiderLocationSync(enabled: boolean, onError?: (message: string) => void) {
  const busy = useRef(false);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    async function tick() {
      if (busy.current || cancelled) return;
      busy.current = true;
      const gps = await readRiderGps();
      if (cancelled) {
        busy.current = false;
        return;
      }
      if (!gps.coords) {
        onError?.(gps.error ?? "Location unavailable");
        busy.current = false;
        return;
      }
      const result = await pushRiderLocation(gps.coords.lng, gps.coords.lat);
      busy.current = false;
      if (result.error) {
        onError?.(result.error);
      }
    }

    void tick();
    const intervalMs = PHASE1_BOGO.riderLocationRefreshSeconds * 1000;
    const handle = setInterval(() => {
      void tick();
    }, intervalMs);

    return () => {
      cancelled = true;
      clearInterval(handle);
    };
  }, [enabled, onError]);
}