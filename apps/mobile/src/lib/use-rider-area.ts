import { riderAreaAccess, type RiderArea } from "@norte/shared";
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useState } from "react";

import { fetchActiveErrands } from "./errands";
import { fetchOwnRiderProfile } from "./rider-profile";

const ELSEWHERE: Record<Exclude<RiderArea, "home">, Href> = {
  jobs: "/jobs" as Href,
  review: "/(rider)/onboarding/review" as Href,
  register: "/(rider)/gate" as Href,
};

/**
 * Keeps a rider screen to the accounts `riderAreaAccess` allows, rechecked
 * whenever the screen comes into focus. Returns true once access is confirmed;
 * render nothing interactive before that.
 */
export function useRiderArea(userId: string | undefined, allowed: readonly RiderArea[]): boolean {
  const [ok, setOk] = useState(false);
  const key = allowed.join(",");

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let cancelled = false;
      (async () => {
        const [profile, active] = await Promise.all([
          fetchOwnRiderProfile(userId),
          fetchActiveErrands(userId),
        ]);
        if (cancelled) return;
        const area = riderAreaAccess(profile?.kycStatus, (active.errands ?? []).length > 0);
        if (key.split(",").includes(area)) {
          setOk(true);
          return;
        }
        setOk(false);
        router.replace(area === "home" ? ("/(rider)/home" as Href) : ELSEWHERE[area]);
      })().catch(() => {
        // Could not check: send the rider to the gate, which works it out again.
        if (!cancelled) router.replace(ELSEWHERE.register);
      });
      return () => {
        cancelled = true;
      };
    }, [userId, key]),
  );

  return ok;
}
