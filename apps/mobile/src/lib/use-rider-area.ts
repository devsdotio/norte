import { riderAreaAccess, type RiderArea } from "@norte/shared";
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useState } from "react";

import { fetchActiveErrands } from "./errands";
import { primedRiderStep } from "./rider-entry";
import { openRiderTab } from "./rider-nav";
import { fetchOwnRiderProfile } from "./rider-profile";

const ELSEWHERE: Record<Exclude<RiderArea, "home" | "jobs">, Href> = {
  review: "/(rider)/onboarding/review" as Href,
  register: "/(rider)/gate" as Href,
};

/**
 * Keeps a rider screen to the accounts `riderAreaAccess` allows, rechecked
 * whenever the screen comes into focus. Returns true once access is confirmed;
 * render nothing interactive before that. Right after sign-in (or launch) the
 * step just resolved for Home is trusted, so Home draws at once under the
 * splash instead of behind a blank check; the focus check still runs.
 */
export function useRiderArea(userId: string | undefined, allowed: readonly RiderArea[]): boolean {
  const [ok, setOk] = useState(() => primedRiderStep(userId) === "home" && allowed.includes("home"));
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
        // Home and Jobs are tabs, which may already be under this screen: go back to them, never stack a second set.
        if (area === "home" || area === "jobs") openRiderTab(`/(rider)/(tabs)/${area}`, ["(rider)"]);
        else router.replace(ELSEWHERE[area]);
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
