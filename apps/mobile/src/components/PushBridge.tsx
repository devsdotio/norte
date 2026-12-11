import { pushRoute, showPushInForeground, type PushData } from "@norte/shared";
import { router, useSegments, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { useAppLockStatus } from "@/lib/app-lock-context";
import { useAuth } from "@/lib/auth-context";
import { getAppFlavor } from "@/lib/flavor";
import { useLaunchReady } from "@/lib/launch-ready";
import { loadNotifications, pushRegistration } from "@/lib/push";

type Tap = { id: string; route: string };

/**
 * Push in the running app (F5.6 part 2, ADR-032). Renders nothing.
 * - Registers this phone once per signed-in account, after the app lock (asks for permission once).
 * - Decides which pushes show as a banner while the app is open (`showPushInForeground`).
 * - Opens the screen a tapped push points to (`pushRoute`), once the person is signed in, unlocked and
 *   past the launch and sign-in steps; each tap is handled once.
 * Off in Expo Go, on web, in prototype mode and without an EAS project id (`pushRegistration.supported`).
 */
export function PushBridge() {
  const { user } = useAuth();
  const lock = useAppLockStatus();
  const launchReady = useLaunchReady();
  const segments = useSegments();
  const flavor = getAppFlavor();
  const supported = pushRegistration.supported();

  const registeredFor = useRef<string | null>(null);
  const pending = useRef<Tap | null>(null);
  const handled = useRef(new Set<string>());
  const [tapCount, setTapCount] = useState(0);

  const open = !!user && launchReady && (lock === "unlocked" || lock === "off");
  // Not while the launch redirect or a sign-in step is on screen: the tap waits for the person's own screen.
  const settled = segments.length > 0 && segments[0] !== "(auth)";

  useEffect(() => {
    if (!supported || !open || !user) return;
    if (registeredFor.current === user.id) return;
    registeredFor.current = user.id;
    void pushRegistration.register({ ask: true });
  }, [supported, open, user]);

  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    let remove: (() => void) | undefined;
    void loadNotifications().then((N) => {
      if (cancelled) return;
      N.setNotificationHandler({
        handleNotification: async (n) => {
          const show = showPushInForeground(n.request.content.data as PushData, flavor);
          return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
        },
      });
      const onTap = (r: import("expo-notifications").NotificationResponse) => {
        if (r.actionIdentifier !== N.DEFAULT_ACTION_IDENTIFIER) return;
        const route = pushRoute(r.notification.request.content.data as PushData, flavor);
        if (!route) return;
        pending.current = { id: r.notification.request.identifier, route };
        setTapCount((n) => n + 1);
      };
      // A tap that opened the app from closed, then later taps.
      void N.getLastNotificationResponseAsync().then((r) => {
        if (r && !cancelled) onTap(r);
      });
      remove = N.addNotificationResponseReceivedListener(onTap).remove;
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [supported, flavor]);

  useEffect(() => {
    const tap = pending.current;
    if (!tap || !open || !settled) return;
    pending.current = null;
    if (handled.current.has(tap.id)) return;
    handled.current.add(tap.id);
    router.push(tap.route as Href);
  }, [tapCount, open, settled]);

  return null;
}
