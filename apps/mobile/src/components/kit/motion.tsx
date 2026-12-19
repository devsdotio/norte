import type React from "react";
import { useEffect, useRef, useState } from "react";
import { uiMotion } from "@norte/shared";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

/**
 * Motion for the kit, driven by the shared `uiMotion` tokens: quick and quiet
 * (≤ 3° tilt, ≤ 10 px travel, ≤ 360 ms) and off when the OS asks for reduced
 * motion. Everything runs on the native driver.
 */

const [ox1, oy1, ox2, oy2] = uiMotion.easing.out;
const [ix1, iy1, ix2, iy2] = uiMotion.easing.in;
const [mx1, my1, mx2, my2] = uiMotion.easing.inOut;

/** Decelerate — things arriving (the house curve). */
export const EASE_OUT = Easing.bezier(ox1, oy1, ox2, oy2);
/** Accelerate — things leaving. */
export const EASE_IN = Easing.bezier(ix1, iy1, ix2, iy2);
/** Symmetric — loops and moves between two resting states. */
export const EASE_IN_OUT = Easing.bezier(mx1, my1, mx2, my2);

export const DURATION = uiMotion.duration;
/**
 * `useNativeDriver` for an `Animated.loop`. On web the native driver plays a
 * loop's first pass and then freezes on its last frame (react-native-web), so
 * loops run on the JS driver there and on the native driver on phones.
 */
export const LOOP_NATIVE_DRIVER = Platform.OS !== "web";
export const SPRING = uiMotion.spring;

/*
 * One app-wide reduce-motion subscription. Each hook used to open its own
 * AccessibilityInfo listener and async query, which on a busy screen meant
 * dozens of native listeners and a first frame that animated before the
 * answer arrived. Now the value is primed once at import and shared.
 */
let reduceMotion = false;
const reduceMotionListeners = new Set<(value: boolean) => void>();

function setReduceMotion(value: boolean) {
  if (value === reduceMotion) return;
  reduceMotion = value;
  reduceMotionListeners.forEach((listener) => listener(value));
}

AccessibilityInfo.isReduceMotionEnabled()
  .then(setReduceMotion)
  .catch(() => undefined);
AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);

/** True when the user turned on "Reduce motion" (iOS) / "Remove animations" (Android). */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(reduceMotion);
  useEffect(() => {
    reduceMotionListeners.add(setReduce);
    // Catch a change that landed between render and subscribe.
    if (reduceMotion !== reduce) setReduce(reduceMotion);
    return () => {
      reduceMotionListeners.delete(setReduce);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return reduce;
}

type FadeInProps = {
  children: React.ReactNode;
  /** ms before this item starts; use `staggerDelay(index)` for a list. */
  delay?: number;
  /** px the item rises from. */
  distance?: number;
  /** ms the entrance takes. */
  duration?: number;
  /** Keep the item hidden and start the entrance once this turns false (e.g. while the launch splash covers it). */
  hold?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Fades and rises its children in once, on mount. */
/** Delay for the item at `index` in a staggered entrance (later items join together). */
export function staggerDelay(index: number, base = 0): number {
  return base + Math.min(index, uiMotion.staggerMax) * uiMotion.stagger;
}

export function FadeIn({
  children,
  delay = 0,
  distance = uiMotion.enterDistance,
  duration = uiMotion.duration.enter,
  hold = false,
  style,
}: FadeInProps) {
  const reduce = useReducedMotion();
  const progress = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (hold) return;
    if (reduce) {
      progress.setValue(1);
      return;
    }
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      easing: EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [hold, reduce, delay, duration, progress]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) },
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Press feedback with a subtle 3D tilt toward the finger: the surface
 * leans up to `maxTilt` degrees and sinks slightly, then springs back.
 */
export function usePressDepth({
  maxTilt = uiMotion.press.tilt,
  sink = uiMotion.press.sink,
}: { maxTilt?: number; sink?: number } = {}) {
  const reduce = useReducedMotion();
  const press = useRef(new Animated.Value(0)).current;
  const tiltX = useRef(new Animated.Value(0)).current;
  const tiltY = useRef(new Animated.Value(0)).current;
  const size = useRef({ w: 1, h: 1 });

  function onLayout(e: LayoutChangeEvent) {
    size.current = { w: e.nativeEvent.layout.width || 1, h: e.nativeEvent.layout.height || 1 };
  }

  function to(value: Animated.Value, toValue: number) {
    return Animated.spring(value, { toValue, useNativeDriver: true, ...SPRING.press });
  }

  function onPressIn(e: GestureResponderEvent) {
    if (reduce) {
      press.setValue(1);
      return;
    }
    const { locationX, locationY } = e.nativeEvent;
    // -1 … 1 from the centre of the surface
    const nx = Math.max(-1, Math.min(1, (locationX / size.current.w) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, (locationY / size.current.h) * 2 - 1));
    Animated.parallel([to(press, 1), to(tiltY, nx), to(tiltX, -ny)]).start();
  }

  function onPressOut() {
    if (reduce) {
      press.setValue(0);
      return;
    }
    Animated.parallel([to(press, 0), to(tiltX, 0), to(tiltY, 0)]).start();
  }

  const style = {
    transform: [
      { perspective: 900 },
      { rotateX: tiltX.interpolate({ inputRange: [-1, 1], outputRange: [`-${maxTilt}deg`, `${maxTilt}deg`] }) },
      { rotateY: tiltY.interpolate({ inputRange: [-1, 1], outputRange: [`-${maxTilt}deg`, `${maxTilt}deg`] }) },
      { scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, sink] }) },
    ],
  };

  return { style, onLayout, onPressIn, onPressOut };
}

/** A looping 0→1→0 value for a soft "breathing" pulse (badges, live dots). */
export function usePulse(active: boolean, period: number = uiMotion.pulse) {
  const reduce = useReducedMotion();
  const value = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active || reduce) {
      value.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, { toValue: 1, duration: period / 2, easing: EASE_IN_OUT, useNativeDriver: LOOP_NATIVE_DRIVER }),
        Animated.timing(value, { toValue: 0, duration: period / 2, easing: EASE_IN_OUT, useNativeDriver: LOOP_NATIVE_DRIVER }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, reduce, period, value]);

  return value;
}
