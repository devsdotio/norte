import { usePathname, useSegments } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { useAppLockStatus } from "@/lib/app-lock-context";
import { useAuth } from "@/lib/auth-context";
import { recoverCapture } from "@/lib/capture-recovery";
import { useLaunchReady } from "@/lib/launch-ready";

import { openRoute } from "./PushBridge";

/** The path a route shows as: without its (groups) and query. */
const pathOf = (route: string) => route.replace(/\?.*$/, "").replace(/\/\([^)]+\)/g, "") || "/";

/**
 * After Android closed Norte behind the camera: reopens the form the person was on (`capture-recovery.ts`), once they
 * are signed in, unlocked and past the launch steps. The form then takes its draft and photo back. Renders nothing.
 */
export function CaptureRecovery() {
  const { user } = useAuth();
  const lock = useAppLockStatus();
  const launchReady = useLaunchReady();
  const segments = useSegments();
  const pathname = usePathname();
  const [route, setRoute] = useState<string | null>(null);
  const readFor = useRef<string | null>(null);

  const userId = user?.id ?? null;
  const open = launchReady && (lock === "unlocked" || lock === "off");
  const settled =
    (segments[0] === "(customer)" || segments[0] === "(rider)") && (segments as readonly string[])[1] !== "gate";

  useEffect(() => {
    // Once per start and account: a note written later belongs to a camera that is open right now.
    if (!userId || !open || readFor.current === userId) return;
    readFor.current = userId;
    void recoverCapture(userId).then(setRoute);
  }, [userId, open]);

  useEffect(() => {
    if (!route || !open || !settled) return;
    setRoute(null);
    if (pathOf(route) !== pathname) openRoute(route, segments);
  }, [route, open, settled, pathname, segments]);

  return null;
}
