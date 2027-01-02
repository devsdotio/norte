import { pushTarget, showPushInForeground, type AppSide, type PushData } from "@norte/shared";
import { router, useSegments, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { useAppLockStatus } from "@/lib/app-lock-context";
import { useAuth } from "@/lib/auth-context";
import { chatRouteAction, openChatErrandId, pushArrived } from "@/lib/open-chat";
import { useLaunchReady } from "@/lib/launch-ready";
import { loadNotifications, needsRegistration, pushRegistration, registeredAfterAuthChange } from "@/lib/push";
import { useSide } from "@/lib/side-context";
import { isRiderTab, openRiderTab } from "@/lib/rider-nav";
import { canRide } from "@/lib/side-state";
import { useSwitchSide } from "@/lib/use-switch-side";

/**
 * A rider tab is reached without stacking a second set of tabs, and a chat takes the place of the chat on screen;
 * anything else opens on top.
 */
export function openRoute(route: string, segments: readonly string[]) {
  if (isRiderTab(route)) openRiderTab(route, segments);
  else {
    const action = chatRouteAction(route, openChatErrandId());
    if (action === "replace") router.replace(route as Href);
    else if (action === "push") router.push(route as Href);
  }
}

/**
 * A tapped push; its target is worked out once the person is on their screen. `switched` = the tap needed the other
 * side and the switch went through: it now waits until that side's screen is reached, then opens its route.
 */
type Tap = { id: string; data: PushData; switched?: { side: AppSide; route: string } };

/**
 * Push in the running app (F5.6 part 2, ADR-032). Renders nothing.
 * - Registers this phone once per signed-in account, after the app lock (asks for permission once).
 * - Decides which pushes show as a banner while the app is open (`showPushInForeground`).
 * - Opens the screen a tapped push points to (`pushTarget`), once the person is signed in, unlocked and
 *   past the launch and sign-in steps; each tap is handled once. A push for the other side switches sides first,
 *   through the same path as Account (`switchSide`: go offline, refused during a job); if the switch doesn't
 *   happen the tap is dropped.
 * Off in Expo Go, on web, in prototype mode and without an EAS project id (`pushRegistration.supported`).
 */
export function PushBridge() {
  const { user } = useAuth();
  const lock = useAppLockStatus();
  const launchReady = useLaunchReady();
  const segments = useSegments();
  const { side, standing } = useSide();
  const switchTo = useSwitchSide();
  // The foreground handler is set once; it reads the side at the moment a push arrives. While the side isn't known
  // yet it uses the customer rules, which show every kind.
  const sideRef = useRef<AppSide>(side ?? "customer");
  useEffect(() => {
    sideRef.current = side ?? "customer";
  }, [side]);
  const supported = pushRegistration.supported();

  const registeredFor = useRef<string | null>(null);
  const pending = useRef<Tap | null>(null);
  const handled = useRef(new Set<string>());
  const [tapCount, setTapCount] = useState(0);

  const open = !!user && launchReady && (lock === "unlocked" || lock === "off");
  // Not while the launch redirect or a sign-in step is on screen: the tap waits for the person's own screen.
  const settled = segments.length > 0 && segments[0] !== "(auth)" && segments[0] !== "entry";

  // A sign-out or another account must never open the previous account's tap, switched or not. Only once an account
  // was signed in: a tap that opened the app from closed arrives before the session is read and must survive that.
  const userId = user?.id ?? null;
  const lastUserId = useRef<string | null>(null);
  useEffect(() => {
    if (lastUserId.current !== null && lastUserId.current !== userId) pending.current = null;
    lastUserId.current = userId;
    // Sign-out unregistered this phone: the same account signing back in must register again.
    registeredFor.current = registeredAfterAuthChange(registeredFor.current, userId);
  }, [userId]);

  // Coming back to the app tries again after no signal, or after notifications were allowed in Settings.
  const [resumes, setResumes] = useState(0);
  const askedFor = useRef<string | null>(null);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setResumes((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!supported || !open || !userId) return;
    if (!needsRegistration(registeredFor.current, userId)) return;
    registeredFor.current = userId;
    // The system prompt shows once per account and run; its closing also counts as coming back.
    const ask = askedFor.current !== userId;
    askedFor.current = userId;
    void pushRegistration.register({ ask }).then((result) => {
      if (result !== "registered" && registeredFor.current === userId) registeredFor.current = null;
    });
  }, [supported, open, userId, resumes]);

  useEffect(() => {
    if (!supported) return;
    let cancelled = false;
    let remove: (() => void) | undefined;
    void loadNotifications().then((N) => {
      if (cancelled) return;
      N.setNotificationHandler({
        handleNotification: async (n) => {
          pushArrived();
          const show = showPushInForeground(n.request.content.data as PushData, sideRef.current, openChatErrandId());
          return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
        },
      });
      const onTap = (r: import("expo-notifications").NotificationResponse) => {
        if (r.actionIdentifier !== N.DEFAULT_ACTION_IDENTIFIER) return;
        pending.current = {
          id: r.notification.request.identifier,
          data: r.notification.request.content.data as PushData,
        };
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
  }, [supported]);

  // The rider standing must be known: it decides whether a rider push applies to this account.
  const standingKnown = standing !== "loading" && standing !== "unknown";

  useEffect(() => {
    const tap = pending.current;
    if (!tap || !open || !settled || !side) return;

    // After a switch: wait until the entry route has landed on the target side's screens (Name / set-PIN may come
    // first), then open the push's screen.
    if (tap.switched) {
      const group = tap.switched.side === "rider" ? "(rider)" : "(customer)";
      if (side !== tap.switched.side || segments[0] !== group) return;
      pending.current = null;
      openRoute(tap.switched.route, segments);
      return;
    }

    if (!standingKnown) return;
    pending.current = null;
    if (handled.current.has(tap.id)) return;
    handled.current.add(tap.id);
    const target = pushTarget(tap.data, canRide(standing));
    if (!target) return;
    if (target.side === side) {
      openRoute(target.route, segments);
      return;
    }
    // The other side: same switch as Account. Blocked or cancelled drops the tap (switchSide already said why).
    void switchTo(target.side, "push").then((result) => {
      // A tap that arrived meanwhile and is still waiting wins. (One handled while this switch ran was refused by
      // useSwitchSide's one-at-a-time guard and dropped.)
      if (result !== "switched" || pending.current) return;
      pending.current = { ...tap, switched: target };
      setTapCount((n) => n + 1);
    });
  }, [tapCount, open, settled, segments, side, standing, standingKnown, switchTo]);

  return null;
}
