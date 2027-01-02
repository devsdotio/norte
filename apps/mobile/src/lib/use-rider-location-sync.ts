import { LOCATION_PUSH_RULES, betterFix, shouldPushFix, type GpsFix, type SentFix } from "@norte/shared";
import { useEffect, useRef } from "react";

import { pushRiderLocation } from "./rider-presence";
import { readRiderGps, watchRiderGps } from "./rider-location";

/**
 * While online (pilot: foreground only, no background task), follow the rider's position and send the fixes worth
 * sending: moves as soon as the rate limit allows, a heartbeat when standing still, never vague fixes or GPS jumps
 * unless the pin would otherwise go stale (`shouldPushFix`). The most accurate recent fix is the one sent.
 */
export function useRiderLocationSync(enabled: boolean, onError?: (message: string) => void, onSent?: () => void) {
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onSentRef = useRef(onSent);
  useEffect(() => {
    onSentRef.current = onSent;
  }, [onSent]);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let sending = false;
    let pending: GpsFix | null = null;
    let lastSent: SentFix | null = null;
    const onlineSinceMs = Date.now();
    let stopWatch: () => void = () => {};

    async function consider(fix: GpsFix) {
      pending = betterFix(pending, fix);
      if (sending || cancelled) return;
      const candidate = pending;
      // Judge the fix as of now, so the rate limit and heartbeat count from the real time.
      const decision = shouldPushFix(
        { ...candidate, atMs: Math.max(candidate.atMs, Date.now()) },
        lastSent,
        LOCATION_PUSH_RULES,
        onlineSinceMs,
      );
      if (!decision.push) return;
      sending = true;
      const result = await pushRiderLocation(candidate.lng, candidate.lat);
      sending = false;
      if (cancelled) return;
      if (result.error) {
        onErrorRef.current?.(result.error);
        return;
      }
      lastSent = { lng: candidate.lng, lat: candidate.lat, atMs: Date.now() };
      if (pending === candidate) pending = null;
      onSentRef.current?.();
    }

    void watchRiderGps(
      (f) => void consider({ lng: f.lng, lat: f.lat, accuracyMeters: f.accuracyMeters, atMs: f.atMs }),
      (message) => onErrorRef.current?.(message),
    ).then((stop) => {
      if (cancelled) stop();
      else stopWatch = stop;
    });

    // Standing still, the phone may send no new fixes: check on the rate-limit beat and, when a heartbeat is due,
    // read one so the pin stays fresh.
    const beat = setInterval(() => {
      if (cancelled || sending) return;
      const due = !lastSent || Date.now() - lastSent.atMs >= LOCATION_PUSH_RULES.heartbeatMs;
      if (pending) void consider(pending);
      else if (due) {
        void readRiderGps({ quiet: true }).then((gps) => {
          if (cancelled) return;
          if (!gps.coords) {
            onErrorRef.current?.(gps.error ?? "Location unavailable");
            return;
          }
          void consider({ ...gps.coords, atMs: Date.now() });
        });
      }
    }, LOCATION_PUSH_RULES.minIntervalMs);

    return () => {
      cancelled = true;
      clearInterval(beat);
      stopWatch();
    };
  }, [enabled]);
}
