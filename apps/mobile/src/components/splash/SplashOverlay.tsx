import { brandColors, uiMotion } from "@norte/shared";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { useLaunchReady } from "@/lib/launch-ready";
import {
  measureSplashTarget,
  primeSplashHandoff,
  setSplashHandoff,
  splashExitPlan,
  splashFlight,
  splashTargetBackdrop,
  waitForSplashTarget,
  withTimeout,
  type Rect,
  type SplashExitPlan,
} from "@/lib/splash-handoff";
import {
  hasSplashPlayed,
  markSplashPlayed,
  splashExit,
  splashPhase,
} from "@/lib/splash-timeline";

import { useReducedMotion } from "../kit/motion";
import { SplashAnimation } from "./SplashAnimation";
import {
  SPLASH_MARK_WIDTH,
  SPLASH_ZOOM_ORIGIN,
  SplashFinalFrame,
  splashMarkCentre,
} from "./SplashFinalFrame";

/** Longest the exit waits for any measurement before falling back (it then zooms through instead of flying). */
const MEASURE_TIMEOUT_MS = 150;
/** Longest the exit waits for the next screen to mount and register its logo. */
const TARGET_WAIT_MS = 250;

type Exit =
  | { plan: "flight"; dx: number; dy: number; scale: number; keepBlue: boolean }
  | { plan: Exclude<SplashExitPlan, "flight"> };

/**
 * The launch splash, drawn as a layer over the whole app once per cold start. The app routes underneath it as soon
 * as it can, so when the splash leaves, the next screen is already drawn.
 *
 * Leaving into a screen that registers its header logo as the target, the splash integrates with it: the emblem flies
 * and shrinks into the header logo while the screen's content enters in step. Into the sign-in screen the blue drops
 * at once (the hero behind is the same blue, so nothing changes); into Home (a returning user) the blue fades as the
 * emblem lands in the header. Into a screen without a logo, the emblem zooms through as the layer fades; under Reduce
 * motion, a plain quick fade.
 *
 * It stays until both the animation has finished and the entry screen is ready (`useLaunchReady`); after
 * `uiMotion.splash.waitSpinnerAfter` of holding, a spinner joins the final frame.
 */
export function SplashOverlay() {
  const ready = useLaunchReady();
  const reduce = useReducedMotion();
  const rootRef = useRef<React.ComponentRef<typeof View>>(null);
  const [active] = useState(() => {
    const show = !hasSplashPlayed();
    // Screens mounting under the splash hold their entrance until it leaves (see AuthShell).
    if (show) primeSplashHandoff("covering");
    return show;
  });
  // Set by the animation itself; the hold is timed from here, so a clock change can't strand the splash.
  const [animationDone, setAnimationDone] = useState(false);
  const [spinnerDue, setSpinnerDue] = useState(false);
  const [exitPlan, setExitPlan] = useState<Exit | null>(null);
  const [gone, setGone] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const scaleProbe = useRef<(() => Promise<number>) | null>(null);
  // Read when the exit starts, so changes mid-exit don't restart it.
  const reduceRef = useRef(reduce);
  reduceRef.current = reduce;

  const onFinished = useCallback(() => setAnimationDone(true), []);

  const phase = active
    ? splashPhase({
        animationDone,
        holdMs: spinnerDue ? uiMotion.splash.waitSpinnerAfter : 0,
        ready,
        reduceMotion: reduce,
      })
    : "done";

  useEffect(() => {
    if (phase !== "holding") return;
    const timer = setTimeout(
      () => setSpinnerDue(true),
      uiMotion.splash.waitSpinnerAfter,
    );
    return () => clearTimeout(timer);
  }, [phase]);

  // Decide how to leave: measure the next screen's logo, if it has one.
  useEffect(() => {
    if (!active || phase !== "done") return;
    markSplashPlayed();
    let cancelled = false;
    // The layer's own frame, in the same window coordinates as the target. Using it (not the window size, which on
    // Android can leave out the status bar) keeps the emblem's start and the logo's position in one system.
    const layer = withTimeout(
      new Promise<Rect | null>((resolve) => {
        const node = rootRef.current;
        if (!node) return resolve(null);
        node.measureInWindow((x, y, width, height) =>
          resolve(width > 0 && height > 0 ? { x, y, width, height } : null),
        );
      }),
      MEASURE_TIMEOUT_MS,
      null,
    );
    // The emblem's real scale right now (not the planned end state), so the flight lands at exactly the logo's size.
    const scale = withTimeout(
      scaleProbe.current ? scaleProbe.current() : Promise.resolve(1),
      MEASURE_TIMEOUT_MS,
      uiMotion.splash.drift,
    );
    void Promise.all([
      waitForSplashTarget(TARGET_WAIT_MS).then(() =>
        measureSplashTarget(MEASURE_TIMEOUT_MS),
      ),
      layer,
      scale,
    ]).then(([target, frame, emblemScale]) => {
      if (cancelled) return;
      const plan = splashExitPlan({
        target: frame ? target : null,
        reduceMotion: reduceRef.current,
      });
      if (plan === "flight" && target && frame) {
        // Everything in the layer's own coordinates; it scales about its centre (React Native's default origin).
        const centre = splashMarkCentre(frame);
        const width = SPLASH_MARK_WIDTH * emblemScale;
        const local = {
          ...target,
          x: target.x - frame.x,
          y: target.y - frame.y,
        };
        setExitPlan({
          plan,
          keepBlue: splashTargetBackdrop() === "differs",
          ...splashFlight({ ...centre, width }, local, {
            x: frame.width / 2,
            y: frame.height / 2,
          }),
        });
      } else {
        setExitPlan({ plan: plan === "flight" ? "zoom" : plan });
      }
      setSplashHandoff("leaving");
    });
    return () => {
      cancelled = true;
    };
  }, [active, phase]);

  useEffect(() => {
    if (!exitPlan) return;
    const timing =
      exitPlan.plan === "flight"
        ? uiMotion.splash.flight
        : splashExit(exitPlan.plan === "fade");
    const [x1, y1, x2, y2] = timing.curve;
    const run = Animated.timing(progress, {
      toValue: 1,
      duration: timing.duration,
      easing: Easing.bezier(x1, y1, x2, y2),
      useNativeDriver: true,
    });
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      // The emblem is now exactly where the screen's own logo is: hand over to it in the same frame.
      setSplashHandoff(exitPlan.plan === "flight" ? "landed" : "none");
      setGone(true);
    };
    run.start(({ finished: done }) => {
      if (done) finish();
    });
    // If frames stall, still take the layer away so it can't sit over the app.
    const safety = setTimeout(finish, timing.duration + 500);
    return () => {
      run.stop();
      clearTimeout(safety);
    };
  }, [exitPlan, progress]);

  // If the splash is dropped mid-way (e.g. the layout remounts), never leave a screen waiting on it.
  useEffect(() => () => setSplashHandoff("none"), []);

  if (!active || gone) return null;

  const leaving = exitPlan !== null;
  const content =
    animationDone && spinnerDue ? (
      // Same layout as the animation's last frame, so the swap doesn't move anything. The spinner stays behind.
      <SplashFinalFrame showSpinner={!leaving} background={false} />
    ) : (
      <SplashAnimation
        onFinished={onFinished}
        background={false}
        scaleProbeRef={scaleProbe}
      />
    );

  return (
    <View
      ref={rootRef}
      collapsable={false}
      // Touches reach the next screen as soon as the splash starts to leave.
      pointerEvents={leaving ? "none" : "auto"}
      accessibilityViewIsModal={!leaving}
      style={StyleSheet.absoluteFill}
    >
      {/* The blue. In a flight into the sign-in screen it goes at once (the hero behind is the same blue); into any
          other screen it fades as the emblem flies. */}
      {exitPlan?.plan === "flight" && !exitPlan.keepBlue ? null : (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            styles.blue,
            leaving && fadeStyle(progress),
          ]}
        />
      )}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          exitPlan?.plan === "flight"
            ? flightStyle(progress, exitPlan)
            : leaving
              ? zoomStyle(progress, exitPlan?.plan === "fade")
              : null,
        ]}
      >
        {content}
      </Animated.View>
    </View>
  );
}

/** Carries the emblem's centre onto the target logo's centre while shrinking it to the logo's width. */
function flightStyle(
  progress: Animated.Value,
  { dx, dy, scale }: { dx: number; dy: number; scale: number },
) {
  return {
    // Default origin (the layer's centre); splashFlight's shift already accounts for it.
    transform: [
      {
        translateX: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, dx],
        }),
      },
      {
        translateY: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, dy],
        }),
      },
      {
        scale: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [1, scale],
        }),
      },
    ],
  };
}

/** Zooms through the emblem's own centre as it dissolves (no zoom under Reduce motion). */
function zoomStyle(progress: Animated.Value, reduceMotion: boolean) {
  const { scaleTo } = splashExit(reduceMotion);
  return {
    transformOrigin: SPLASH_ZOOM_ORIGIN,
    ...fadeStyle(progress),
    transform: [
      {
        scale: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [1, scaleTo],
        }),
      },
    ],
  };
}

/** The fade trails the zoom a little: the emblem is visibly moving before it starts to dissolve. */
function fadeStyle(progress: Animated.Value) {
  return {
    opacity: progress.interpolate({
      inputRange: [0, 0.25, 1],
      outputRange: [1, 0.85, 0],
    }),
  };
}

const styles = StyleSheet.create({
  blue: { backgroundColor: brandColors.electricBlue },
});
