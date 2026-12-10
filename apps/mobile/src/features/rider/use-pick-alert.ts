import { useCallback, useRef } from "react";
import { Vibration } from "react-native";

import { fetchIncomingErrands, type ErrandRow } from "@/lib/errands";
import { haptics } from "@/lib/haptics";
import { useLiveErrands } from "@/lib/use-live-errands";

import { takeNewPicks } from "./new-picks";

/** Long enough to feel in a pocket or a phone mount: buzz, pause, buzz. */
const PICK_VIBRATION_MS = [0, 500, 250, 500];

/** Buzz the phone for a new pick (F5.6). Push adds sound with the app closed (ADR-032). */
export function alertNewPick(): void {
  Vibration.vibrate(PICK_VIBRATION_MS);
  haptics.warning();
}

/**
 * While `riderId` is set (the rider is online), watch for customers picking
 * this rider and call `onNewPick` once per new pick. A pick sets the errand's
 * `rider_id`, so Realtime delivers it to this rider (RLS). Picks already seen
 * on this screen don't alert again.
 */
export function usePickAlert(
  riderId: string | null | undefined,
  onNewPick: (job: ErrandRow) => void,
): void {
  const seen = useRef(new Set<string>());
  const callback = useRef(onNewPick);
  callback.current = onNewPick;

  const check = useCallback(async () => {
    if (!riderId) return;
    const result = await fetchIncomingErrands(riderId);
    for (const job of takeNewPicks(seen.current, result.errands ?? [])) {
      callback.current(job);
    }
  }, [riderId]);

  useLiveErrands(riderId ? { riderId } : null, () => void check());
}
