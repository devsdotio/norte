import { type RiderStep } from "@norte/shared";
import { Redirect, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { LaunchLoading } from "@/components/launch-loading";
import { ProfileRetry } from "@/features/customer/ProfileRetry";
import { appLockSupported, useAppLock } from "@/lib/app-lock-context";
import { useAuth } from "@/lib/auth-context";
import { RIDER_STEP_HREFS } from "@/lib/entry-route";
import { resolveRiderStep, useRiderEntryRetry, useRiderStanding } from "@/lib/rider-entry";
import { shouldRereadStanding } from "@/lib/side-state";

type GateRead =
  | { kind: "checking" }
  | { kind: "step"; step: RiderStep }
  | { kind: "none" }
  | { kind: "error"; message: string };

/**
 * Works out a rider's next registration step again (after a screen finds the rider somewhere they don't belong, or the
 * step couldn't be read at sign-in). The launch and the Code step skip it: they go straight to the step. An account
 * with no rider row is never sent on to registration from here (F1.13): the entry reads its standing again.
 */
export default function RiderGateScreen() {
  const { user, session, loading: authLoading, signOut } = useAuth();
  const appLock = useAppLock();
  const retryRiderEntry = useRiderEntryRetry();
  // Read when the gate's own read lands, not a reason to read again (keeps the effect from re-running on it).
  const standing = useRiderStanding();
  const standingRef = useRef(standing);
  useEffect(() => {
    standingRef.current = standing;
  }, [standing]);
  const [read, setRead] = useState<GateRead>({ kind: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (authLoading || !session || !user) return;
    let cancelled = false;
    resolveRiderStep(user.id).then(
      (step) => {
        if (cancelled) return;
        if (step === null) {
          // The entry's standing was stale (or never read): make it read again before the entry decides.
          retryRiderEntry();
          setRead({ kind: "none" });
        } else {
          // The shared standing couldn't be read but the rider row can: read it again so the side, Account's switch
          // and push see a rider. Only from "unknown", never "loading", so the gate and the entry can't loop.
          if (shouldRereadStanding(standingRef.current)) retryRiderEntry();
          setRead({ kind: "step", step });
        }
      },
      (err: unknown) => {
        if (cancelled) return;
        setRead({
          kind: "error",
          message:
            err instanceof Error
              ? err.message
              : "We couldn't load your rider profile. Please try again.",
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [authLoading, session, user, attempt, retryRiderEntry]);

  if (!authLoading && !session) {
    return <Redirect href="/(auth)/phone" />;
  }
  if (authLoading || read.kind === "checking") {
    return <LaunchLoading />;
  }

  // No rider row: back to the entry, which has been told to read the standing again. Never registration, never a PIN.
  if (read.kind === "none") return <Redirect href="/" />;

  if (read.kind === "error") {
    return (
      <ProfileRetry
        message={read.message}
        onRetry={() => {
          setRead({ kind: "checking" });
          setAttempt((n) => n + 1);
        }}
        onSignOut={() => void signOut()}
      />
    );
  }

  // Riders must lock the app before onboarding or Home (F1.12, ADR-042).
  if (appLockSupported && appLock.status === "unknown") {
    return <LaunchLoading />;
  }
  if (appLockSupported && !appLock.hasLock) {
    return <Redirect href={"/(auth)/set-pin?mode=required" as Href} />;
  }

  return <Redirect href={RIDER_STEP_HREFS[read.step]} />;
}
