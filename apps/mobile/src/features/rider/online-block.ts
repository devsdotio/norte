import type { IconName } from "@/components/kit";
import type { CreditSummary } from "@/lib/rider-credit";

import { pesoFromCentavos } from "../shared/money";
import { needsCreditToGoOnline } from "./credit-catalog";

/** Why the rider can't go online. The first two are known before the tap, the location ones after trying. */
export type OnlineBlock = "not_verified" | "low_credit" | "no_zone" | "location_denied" | "location_off";

/** What stands in the way, before asking the phone or the server. The server still has the last word. */
export function onlineBlock(input: {
  kycApproved: boolean;
  zoneReady: boolean;
  /** Null when it couldn't be read: then the server decides. */
  credit: CreditSummary | null;
}): OnlineBlock | null {
  if (!input.kycApproved) return "not_verified";
  if (!input.zoneReady) return "no_zone";
  if (input.credit && needsCreditToGoOnline(input.credit)) return "low_credit";
  return null;
}

/** The dialog for each reason: what's wrong, and the button that fixes it. */
export function onlineBlockCopy(
  block: OnlineBlock,
  credit: CreditSummary | null,
): { icon: IconName; title: string; body: string; fix: string } {
  switch (block) {
    case "not_verified":
      return {
        icon: "shield-checkmark-outline",
        title: "You're not verified yet",
        body: "You can go online once Norte approves your application.",
        fix: "See my application",
      };
    case "low_credit":
      return {
        icon: "wallet-outline",
        title: "Top up to go online",
        body: credit
          ? `You need at least ${pesoFromCentavos(credit.minOnlineCentavos)} of commission credit. You have ${pesoFromCentavos(credit.availableCentavos)}.`
          : "You need more commission credit to go online.",
        fix: "Top up",
      };
    case "no_zone":
      return {
        icon: "cloud-offline-outline",
        title: "Couldn't load your area",
        body: "Check your connection, then try again.",
        fix: "Try again",
      };
    case "location_denied":
      return {
        icon: "location-outline",
        title: "Norte can't see your location",
        body: "Customers are matched to riders nearby. Allow location for Norte in your phone's settings.",
        fix: "Open settings",
      };
    case "location_off":
      return {
        icon: "location-outline",
        title: "We couldn't find you",
        body: "Turn on location on your phone, or move somewhere with a clearer view of the sky, then try again.",
        fix: "Open settings",
      };
  }
}
