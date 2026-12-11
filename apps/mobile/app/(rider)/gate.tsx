import { type RiderStep } from "@norte/shared";
import { Redirect } from "expo-router";
import { useEffect, useState } from "react";

import { LaunchLoading } from "@/components/launch-loading";
import { useAuth } from "@/lib/auth-context";
import { RIDER_STEP_HREFS } from "@/lib/entry-route";
import { resolveRiderStep } from "@/lib/rider-entry";

/**
 * Works out a rider's next registration step again (after a screen finds the rider somewhere they don't belong, or the
 * step couldn't be read at sign-in). The launch and the Code step skip it: they go straight to the step.
 */
export default function RiderGateScreen() {
  const { user, session, loading: authLoading } = useAuth();
  const [checking, setChecking] = useState(true);
  const [target, setTarget] = useState<RiderStep>("tier");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!session || !user) {
      setChecking(false);
      return;
    }
    let cancelled = false;
    resolveRiderStep(user.id).then(
      (step) => {
        if (cancelled) return;
        setTarget(step);
        setChecking(false);
      },
      (err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "We couldn't load your rider profile. Please try again.");
        setChecking(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [authLoading, session, user]);

  if (!authLoading && !session) {
    return <Redirect href="/(auth)/phone" />;
  }

  if (authLoading || checking) {
    return <LaunchLoading />;
  }

  if (error) {
    return <Redirect href={{ pathname: "/(rider)/onboarding/tier", params: { loadError: error } }} />;
  }

  return <Redirect href={RIDER_STEP_HREFS[target]} />;
}
