import type { AppSide } from "@norte/shared";
import { router } from "expo-router";
import { useCallback, useRef } from "react";

import { useAuth } from "./auth-context";
import { confirmAction, showNotice } from "./confirm";
import { fetchActiveErrands } from "./errands";
import { fetchOwnRiderPresence, setRiderOnline } from "./rider-presence";
import { useSide } from "./side-context";
import { canRide, mayBeRider } from "./side-state";
import { SWITCH_MESSAGES, switchSide, type SwitchResult } from "./side-switch";

/**
 * `switchSide` wired to the app (F1.13): the rider's presence and jobs, the go-offline RPC, the native confirm and
 * notice, the side context, and `router.replace(ENTRY_PATH)` so `entryRoute` decides the screen. A second call while one
 * is running is ignored ("cancelled").
 */
export function useSwitchSide(): (to: AppSide, source: "account" | "push") => Promise<SwitchResult> {
  const { user } = useAuth();
  const { standing, setSide, startRider } = useSide();
  const running = useRef(false);

  return useCallback(
    async (to, source) => {
      if (!user || running.current) return "cancelled";
      running.current = true;
      try {
        return await switchSide(to, {
          source,
          canRide: canRide(standing),
          mayBeRider: mayBeRider(standing),
          fetchOwnRiderPresence: () => fetchOwnRiderPresence(user.id),
          fetchActiveErrands: () => fetchActiveErrands(user.id),
          setRiderOnline,
          confirm: () => confirmAction(SWITCH_MESSAGES.confirmOffline),
          tell: (message) => showNotice({ title: "Can't switch right now", message }),
          setSide,
          startRider,
          replace: (href) => router.replace(href),
        });
      } finally {
        running.current = false;
      }
    },
    [user, standing, setSide, startRider],
  );
}
