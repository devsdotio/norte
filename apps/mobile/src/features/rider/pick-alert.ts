import { Vibration } from "react-native";

import { haptics } from "@/lib/haptics";

/** Long enough to feel in a pocket or a phone mount: buzz, pause, buzz. */
const PICK_VIBRATION_MS = [0, 500, 250, 500];

/** Buzz the phone for a new pick (F5.6). Push adds sound with the app closed (ADR-032). */
export function alertNewPick(): void {
  Vibration.vibrate(PICK_VIBRATION_MS);
  haptics.warning();
}
