import type React from "react";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

/**
 * Motion for the kit. Everything here is subtle (≤ 4° tilt, ≤ 16 px travel,
 * ≤ 600 ms) and switches off when the OS asks for reduced motion.
 */

export const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);

let reduceMotionCache = false;

/** True when the user turned on "Reduce motion" (iOS) / "Remove animations" (Android). */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(reduceMotionCache);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        reduceMotionCache = value;
        if (alive) setReduce(value);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (value) => {
      reduceMotionCache = value;
      setReduce(value);
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

type FadeInProps = {
  children: React.ReactNode;
  /** ms before this item starts; use index × 60 for a stagger. */
  delay?: number;
  /** px the item rises from. */
  distance?: number;
  /** ms the entrance takes. */
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

/** Fades and rises its children in once, on mount. */
export function FadeIn({ children, delay = 0, distance = 14, duration = 560, style }: FadeInProps) {
  const reduce = useReducedMotion();
  const progress = useRef(new Animated.Value(reduceMotionCache ? 1 : 0)).current;

  useEffect(() => {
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
  }, [reduce, delay, duration, progress]);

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
export function usePressDepth({ maxTilt = 4, sink = 0.975 }: { maxTilt?: number; sink?: number } = {}) {
  const reduce = useReducedMotion();
  const press = useRef(new Animated.Value(0)).current;
  const tiltX = useRef(new Animated.Value(0)).current;
  const tiltY = useRef(new Animated.Value(0)).current;
  const size = useRef({ w: 1, h: 1 });

  function onLayout(e: LayoutChangeEvent) {
    size.current = { w: e.nativeEvent.layout.width || 1, h: e.nativeEvent.layout.height || 1 };
  }

  function to(value: Animated.Value, toValue: number) {
    return Animated.spring(value, { toValue, useNativeDriver: true, speed: 28, bounciness: 6 });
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
export function usePulse(active: boolean, period = 1800) {
  const reduce = useReducedMotion();
  const value = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active || reduce) {
      value.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, { toValue: 1, duration: period / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(value, { toValue: 0, duration: period / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, reduce, period, value]);

  return value;
}
