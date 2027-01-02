import type React from "react";
import { useEffect, useState } from "react";
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { color, edge } from "@/components/kit";
import { useReducedMotion } from "@/components/kit/motion";
import { useHeldBySplash } from "@/components/splash/useSplashCatch";

/** An iOS spring (SwiftUI's response in seconds and damping fraction) in React Native's terms, for a mass of 1. */
const iosSpring = (response: number, dampingFraction: number) => ({
  stiffness: (2 * Math.PI / response) ** 2,
  damping: (4 * Math.PI * dampingFraction) / response,
  mass: 1,
});
const POP_SPRING = iosSpring(0.4, 0.7);
/** Slower than the pop so the spread can be followed; goes about 3% past full width, then settles. */
const SPREAD_SPRING = iosSpring(0.6, 0.74);
/** ms the screen gets to settle before the circle shows, and ms the circle shows before it spreads. */
const SETTLE_MS = 200;
const CIRCLE_MS = 360;

/**
 * A white floating bar that arrives as a circle in the middle, then springs open to both sides. Once per mount, after the
 * launch splash; already open with reduced motion.
 *
 * Nothing changes width, so it all runs on the native driver: a full-width clip that slides left is cut by a fixed
 * one, and what both let through is a pill with true round ends at every step. The content slides back by the same
 * amount, so it holds still and is uncovered.
 */
export function SpreadIn({
  children,
  radius,
  style,
  contentStyle,
}: {
  children: React.ReactNode;
  radius: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const reduce = useReducedMotion();
  const held = useHeldBySplash();
  const [pop] = useState(() => new Animated.Value(0));
  const [spread] = useState(() => new Animated.Value(0));
  /** The bar's width, and how much of it is hidden while it is a circle; null until measured. */
  const [travel, setTravel] = useState<{ width: number; gap: number } | null>(null);
  const measured = travel !== null;

  useEffect(() => {
    if (reduce) {
      pop.setValue(1);
      spread.setValue(1);
      return;
    }
    if (!measured || held) return;
    const entrance = Animated.parallel([
      Animated.spring(pop, { toValue: 1, ...POP_SPRING, delay: SETTLE_MS, useNativeDriver: true }),
      Animated.spring(spread, { toValue: 1, ...SPREAD_SPRING, delay: SETTLE_MS + CIRCLE_MS, useNativeDriver: true }),
    ]);
    entrance.start();
    return () => entrance.stop();
  }, [reduce, measured, held, pop, spread]);

  const gap = travel?.gap ?? 0;
  const from = (start: number) =>
    spread.interpolate({ inputRange: [0, 1], outputRange: [start, 0], extrapolateRight: "clamp" });
  // Past full width there is nothing left to uncover, so the spring's overshoot stretches the bar at the same speed.
  const stretch = spread.interpolate({
    inputRange: [1, 2],
    outputRange: [1, 1 + (travel ? travel.gap / travel.width : 0)],
    extrapolateLeft: "clamp",
  });

  return (
    <Animated.View
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (!measured && width > 0) setTravel({ width, gap: Math.max(0, width - height) });
      }}
      style={[
        style,
        {
          opacity: pop.interpolate({ inputRange: [0, 0.6], outputRange: [0, 1], extrapolate: "clamp" }),
          transform: [
            { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
            { scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
            { translateX: from(gap / 2) },
            { scaleX: stretch },
          ],
        },
      ]}
    >
      <View style={[styles.clip, { borderRadius: radius }]}>
        <Animated.View style={[styles.clip, styles.fill, { borderRadius: radius, transform: [{ translateX: from(-gap) }] }]}>
          <Animated.View style={[contentStyle, { transform: [{ translateX: from(gap) }] }]}>{children}</Animated.View>
        </Animated.View>
      </View>
      {/* The hairline is drawn full width, so it only comes in as the bar reaches its ends. */}
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.edge,
          { borderRadius: radius, opacity: spread.interpolate({ inputRange: [0, 0.9, 1], outputRange: [0, 0, 1], extrapolate: "clamp" }) },
        ]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  fill: { backgroundColor: color.white },
  edge: { boxShadow: edge },
});
