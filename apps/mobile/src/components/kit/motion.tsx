import type React from "react";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { uiMotion } from "@norte/shared";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Platform,
  StyleSheet,
  View,
  type ImageProps,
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
const [gx1, gy1, gx2, gy2] = uiMotion.easing.glide;

/** Decelerate — things arriving (the house curve). */
export const EASE_OUT = Easing.bezier(ox1, oy1, ox2, oy2);
/** Accelerate — things leaving. */
export const EASE_IN = Easing.bezier(ix1, iy1, ix2, iy2);
/** Symmetric — loops and moves between two resting states. */
export const EASE_IN_OUT = Easing.bezier(mx1, my1, mx2, my2);

/** Quick off the mark, long soft landing — sheets, and highlights moving between choices. */
export const EASE_GLIDE = Easing.bezier(gx1, gy1, gx2, gy2);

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
 * Swaps what it shows in place: when `id` changes, the old content fades out over the new one fading in, so a status
 * or a number changes without a jump. The old one is gone by halfway, so two texts are never both readable. The new
 * content sets the size. Same `id`: children just update.
 */
export function Crossfade({
  id,
  children,
  style,
}: {
  id: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const reduce = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(1));
  const last = useRef({ id, node: children });
  const [leaving, setLeaving] = useState<React.ReactNode>(null);

  // Every render: remembers the content on screen, so it can fade out when the next one has another id.
  useLayoutEffect(() => {
    const previous = last.current;
    last.current = { id, node: children };
    if (previous.id === id || reduce) return;
    setLeaving(previous.node);
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: DURATION.base,
      easing: EASE_IN_OUT,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setLeaving(null);
    });
  });
  useEffect(() => () => progress.stopAnimation(), [progress]);

  return (
    <View style={style}>
      <Animated.View style={{ opacity: progress }}>{children}</Animated.View>
      {leaving ? (
        <Animated.View
          aria-hidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={[styles.leaving, { opacity: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0, 0] }) }]}
        >
          {leaving}
        </Animated.View>
      ) : null}
    </View>
  );
}

/** A 0 → 1 value that follows `on` with the glide curve; it starts at rest, so nothing plays on the first frame. */
export function useGlide(to: number, duration: number = DURATION.base): Animated.Value {
  const reduce = useReducedMotion();
  const [value] = useState(() => new Animated.Value(to));
  useEffect(() => {
    if (reduce) {
      value.setValue(to);
      return;
    }
    const anim = Animated.timing(value, { toValue: to, duration, easing: EASE_GLIDE, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [to, duration, reduce, value]);
  return value;
}

/**
 * For something that leaves the screen (a sheet, a dialog, a toast): `shown` goes 0 → 1 as it arrives and back to 0 as
 * it leaves, and `mounted` stays true until it is gone. Keep its content in `Held`, so it doesn't empty on the way out.
 * `ready` holds the entrance (e.g. until the sheet is measured); `exit: false` removes it at once.
 */
export function usePresence(visible: boolean, { ready = true, exit = true }: { ready?: boolean; exit?: boolean } = {}) {
  const reduce = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(0));
  const [was, setWas] = useState(visible);
  const [leaving, setLeaving] = useState(false);
  if (was !== visible) {
    setWas(visible);
    setLeaving(!visible && exit && !reduce);
  }

  useEffect(() => {
    if (!visible && !leaving) {
      shown.setValue(0);
      return;
    }
    if (visible && !ready) return;
    if (visible && reduce) {
      shown.setValue(1);
      return;
    }
    const anim = Animated.timing(shown, {
      toValue: visible ? 1 : 0,
      duration: visible ? DURATION.slow : DURATION.base,
      easing: visible ? EASE_GLIDE : EASE_IN,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished && !visible) setLeaving(false);
    });
    return () => anim.stop();
  }, [visible, leaving, ready, reduce, shown]);

  return { mounted: visible || leaving, leaving, shown };
}

/** Keeps showing its last content while not `active`, so what is leaving doesn't change or empty on the way out. */
export const Held = memo(
  function Held({ children }: { active: boolean; children: React.ReactNode }) {
    return <>{children}</>;
  },
  (_, next) => !next.active,
);

/** Pops its children (a count badge) in when they appear and each time `value` changes. */
export function Pop({ value, children, style }: { value: string | number; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduce) return;
    scale.setValue(0.6);
    const anim = Animated.spring(scale, { toValue: 1, useNativeDriver: true, ...SPRING.select });
    anim.start();
    return () => {
      anim.stop();
      scale.setValue(1);
    };
  }, [value, reduce, scale]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

/** Photos already shown once: they don't fade again (e.g. when a sent message replaces the one being sent). */
const shownPhotos = new Set<string>();

/** A photo that fades in over its placeholder colour the first time it loads, instead of popping in. */
export function FadeImage({ style, onLoad, ...rest }: ImageProps) {
  const { source } = rest;
  const uri = source && typeof source === "object" && "uri" in source ? source.uri : undefined;
  const [loaded, setLoaded] = useState(() => uri != null && shownPhotos.has(uri));
  const opacity = useGlide(loaded ? 1 : 0, DURATION.slow);
  return (
    <View style={[style as StyleProp<ViewStyle>, styles.photo]}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>
        <Image
          {...rest}
          style={StyleSheet.absoluteFill}
          onLoad={(e) => {
            if (uri) shownPhotos.add(uri);
            setLoaded(true);
            onLoad?.(e);
          }}
        />
      </Animated.View>
    </View>
  );
}

/** Press feedback: the surface sinks slightly, then springs back. */
export function usePressDepth({ sink = uiMotion.press.sink }: { sink?: number } = {}) {
  const reduce = useReducedMotion();
  const press = useRef(new Animated.Value(0)).current;

  function to(toValue: number) {
    if (reduce) {
      press.setValue(toValue);
      return;
    }
    Animated.spring(press, { toValue, useNativeDriver: true, ...SPRING.press }).start();
  }

  return {
    style: { transform: [{ scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, sink] }) }] },
    onPressIn: () => to(1),
    onPressOut: () => to(0),
  };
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

const styles = StyleSheet.create({
  photo: {
    overflow: "hidden",
  },
  // Cut to the new content's size, so an old second line never sits on what is below.
  leaving: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
  },
});
