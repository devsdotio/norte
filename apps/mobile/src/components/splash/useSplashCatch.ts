import type React from "react";
import { useEffect, useRef } from "react";
import type { View } from "react-native";

import {
  getSplashHandoff,
  registerSplashTarget,
  type Rect,
  type SplashBackdrop,
} from "@/lib/splash-handoff";

import { useSplashHandoff } from "./useSplashHandoff";

/**
 * For a screen's logo that the launch splash can fly into. Only a screen that mounted under the splash (`fromSplash`)
 * registers; it hides its logo until the emblem has landed on it.
 */
export function useSplashCatch(backdrop: SplashBackdrop, enabled = true) {
  const handoff = useSplashHandoff();
  const fromSplash = useRef(enabled && getSplashHandoff() === "covering").current;
  const markRef = useRef<React.ComponentRef<typeof View>>(null);

  useEffect(() => {
    if (!fromSplash) return;
    return registerSplashTarget(
      () =>
        new Promise<Rect | null>((resolve) => {
          const node = markRef.current;
          if (!node) return resolve(null);
          node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
        }),
      backdrop,
    );
  }, [fromSplash, backdrop]);

  return {
    markRef,
    /** Show the logo: straight away without a splash, else once the emblem has landed (or the splash has gone). */
    logoShown: !fromSplash || handoff === "landed" || handoff === "none",
  };
}

/** True while the launch splash still covers a screen that mounted under it: hold its entrance until then. */
export function useHeldBySplash(): boolean {
  const handoff = useSplashHandoff();
  const fromSplash = useRef(getSplashHandoff() === "covering").current;
  return fromSplash && handoff === "covering";
}
