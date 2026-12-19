import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

/**
 * Haptic feedback for outcomes only (iOS convention): a confirmed action or a
 * failed one, never ordinary taps. The OS applies the person's system haptics
 * setting; web has no haptics, so calls there do nothing.
 */
const enabled = Platform.OS === "ios" || Platform.OS === "android";

function run(effect: () => Promise<void>) {
  if (!enabled) return;
  effect().catch(() => undefined);
}

export const haptics = {
  /** A light tick for a step forward or a one-tap fill (order stepper). */
  tap: () => run(() => Haptics.selectionAsync()),
  /** Something the person did worked: code verified, place saved, pin added. */
  success: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** It didn't: wrong code, couldn't send, couldn't save. */
  error: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
  /** Worked, but with a caveat the person should notice: pin not saved (outside zone, location off). */
  warning: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
};
