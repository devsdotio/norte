import { useSyncExternalStore } from "react";

import {
  getSplashHandoff,
  subscribeSplashHandoff,
  type SplashHandoff,
} from "@/lib/splash-handoff";

/** The launch splash's hand-off state, re-rendering when it changes. */
export function useSplashHandoff(): SplashHandoff {
  return useSyncExternalStore(
    subscribeSplashHandoff,
    getSplashHandoff,
    getSplashHandoff,
  );
}
