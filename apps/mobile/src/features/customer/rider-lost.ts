import { ErrandStatus } from "@norte/shared";

/** The errand went back to "Pick a rider": why, by where it was before. Null when the customer's own rider wasn't lost. */
export function riderLostMessage(before: ErrandStatus): string | null {
  switch (before) {
    case ErrandStatus.AwaitingConfirm:
      return "That rider didn't accept your errand. Pick another one.";
    case ErrandStatus.Confirmed:
    case ErrandStatus.PickingUp:
      return "Your rider can't do this errand. Pick another one.";
    default:
      return null;
  }
}
