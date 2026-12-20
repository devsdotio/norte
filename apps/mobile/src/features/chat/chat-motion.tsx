import { uiMotion } from "@norte/shared";
import type React from "react";
import { createContext, useContext, useEffect, useState } from "react";
import { Animated, View } from "react-native";

import { color } from "@/components/kit";
import { EASE_OUT, LOOP_NATIVE_DRIVER, SPRING, useReducedMotion } from "@/components/kit/motion";

/**
 * Chat motion (F5.5): a message that arrives while the chat is open pops in from its side; history that was
 * already there when the chat opened does not. Each message animates once, even when its "Sending…" bubble is
 * swapped for the sent one (same key). All off when the OS asks for reduced motion.
 */

/** Which messages have shown already. Ready once the first page is on screen, so history never animates. */
export class EnterRegistry {
  private keys = new Set<string>();
  private ready = false;

  /** True the first time a key is seen after the first page; records it either way. */
  claim(key: string): boolean {
    const fresh = this.ready && !this.keys.has(key);
    this.keys.add(key);
    return fresh;
  }

  markReady() {
    this.ready = true;
  }
}

const RegistryContext = createContext<EnterRegistry | null>(null);
export const EnterRegistryProvider = RegistryContext.Provider;

/** Wraps a bubble: springs it in from its own side (mine from the right, theirs from the left) when new. */
export function BubbleEnter({
  itemKey,
  fromRight,
  children,
}: {
  itemKey: string;
  fromRight: boolean;
  children: React.ReactNode;
}) {
  const registry = useContext(RegistryContext);
  const reduce = useReducedMotion();
  // Decided once, when the bubble mounts.
  const [animate] = useState(() => (registry ? registry.claim(itemKey) : false));
  const [progress] = useState(() => new Animated.Value(animate && !reduce ? 0 : 1));

  useEffect(() => {
    if (!animate || reduce) {
      progress.setValue(1);
      return;
    }
    const anim = Animated.spring(progress, {
      toValue: 1,
      useNativeDriver: true,
      ...SPRING.select,
    });
    anim.start();
    return () => anim.stop();
  }, [animate, reduce, progress]);

  return (
    <Animated.View
      style={{
        opacity: progress.interpolate({
          inputRange: [0, 0.6, 1],
          outputRange: [0, 1, 1],
          extrapolate: "clamp",
        }),
        transformOrigin: fromRight ? "bottom right" : "bottom left",
        transform: [
          {
            translateY: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [uiMotion.enterDistance, 0],
            }),
          },
          {
            translateX: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [fromRight ? 12 : -12, 0],
            }),
          },
          {
            scale: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [0.9, 1],
            }),
          },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** A small thing appearing in place (Seen, Report, an error): a quick fade and drop. */
export function Appear({
  children,
  distance = 4,
}: {
  children: React.ReactNode;
  distance?: number;
}) {
  const reduce = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(reduce ? 1 : 0));

  useEffect(() => {
    if (reduce) {
      progress.setValue(1);
      return;
    }
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: uiMotion.duration.base,
      easing: EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [reduce, progress]);

  return (
    <Animated.View
      style={{
        opacity: progress,
        transform: [
          {
            translateY: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [-distance, 0],
            }),
          },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** Breathes while `active`: "Sending…", and the loading placeholders (no spinners in chat). Still with reduced motion. */
export function usePulse(active: boolean) {
  const reduce = useReducedMotion();
  const [value] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!active || reduce) {
      value.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, {
          toValue: 0.45,
          duration: 600,
          useNativeDriver: LOOP_NATIVE_DRIVER,
        }),
        Animated.timing(value, {
          toValue: 1,
          duration: 600,
          useNativeDriver: LOOP_NATIVE_DRIVER,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, reduce, value]);
  return value;
}

/** Three dots rising in turn: older messages on their way. */
export function LoadingDots({ label }: { label: string }) {
  const reduce = useReducedMotion();
  const [dots] = useState(() => [0, 1, 2].map(() => new Animated.Value(0)));
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(
      Animated.stagger(
        140,
        dots.map((d) =>
          Animated.sequence([
            Animated.timing(d, { toValue: 1, duration: 280, useNativeDriver: LOOP_NATIVE_DRIVER }),
            Animated.timing(d, { toValue: 0, duration: 280, useNativeDriver: LOOP_NATIVE_DRIVER }),
          ]),
        ),
      ),
    );
    loop.start();
    return () => loop.stop();
  }, [reduce, dots]);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={{ flexDirection: "row", justifyContent: "center", gap: 6, paddingVertical: 12 }}
    >
      {dots.map((d, i) => (
        <Animated.View
          key={i}
          style={{
            width: 7,
            height: 7,
            borderRadius: 4,
            backgroundColor: color.textSubtle,
            opacity: d.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
            transform: [{ translateY: d.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) }],
          }}
        />
      ))}
    </View>
  );
}
