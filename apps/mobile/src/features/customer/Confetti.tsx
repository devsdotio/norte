import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { color, useReducedMotion } from "@/components/kit";

const CONFETTI_COLORS = [
  color.coral,
  color.lavender,
  color.white,
  "#FFC94D",
  color.blue,
];
const CONFETTI = Array.from({ length: 22 }, (_, i) => {
  const angle = (i / 22) * Math.PI * 2 + (i % 3) * 0.2;
  const distance = 120 + (i % 5) * 28;
  return {
    x: Math.cos(angle) * distance,
    // Up first, then gravity pulls the far end down.
    y: Math.sin(angle) * distance - 40 + (i % 4) * 30,
    spin: (i % 2 ? 1 : -1) * (180 + (i % 4) * 120),
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length] ?? color.coral,
    w: i % 3 === 0 ? 12 : 8,
    h: i % 3 === 0 ? 6 : 12,
  };
});

/** The pieces, thrown from the middle of their parent as `progress` goes 0 → 1. */
export function ConfettiPieces({ progress }: { progress: Animated.Value }) {
  return CONFETTI.map((c, i) => (
    <Animated.View
      key={i}
      pointerEvents="none"
      style={[
        styles.piece,
        {
          width: c.w,
          height: c.h,
          backgroundColor: c.color,
          opacity: progress.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 1, 0] }),
          transform: [
            { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, c.x] }) },
            { translateY: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, c.y, c.y + 90] }) },
            { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${c.spin}deg`] }) },
          ],
        },
      ]}
    />
  ));
}

/**
 * One burst over the screen when `on` turns true in front of the customer. Nothing when it was already true on open
 * (an old delivered errand), and nothing with reduced motion. Put it last in its parent, so it draws on top.
 */
export function ConfettiBurst({ on }: { on: boolean }) {
  const reduce = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const [was, setWas] = useState(on);
  const [playing, setPlaying] = useState(false);
  if (was !== on) {
    setWas(on);
    setPlaying(on && !reduce);
  }

  useEffect(() => {
    if (!playing) return;
    progress.setValue(0);
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: 1300,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setPlaying(false);
    });
    return () => anim.stop();
  }, [playing, progress]);

  return playing ? (
    <View pointerEvents="none" aria-hidden style={styles.burst}>
      <ConfettiPieces progress={progress} />
    </View>
  ) : null;
}

const styles = StyleSheet.create({
  piece: { position: "absolute", borderRadius: 2 },
  // From the delivered drawing, top right of the status card.
  burst: { position: "absolute", top: 76, right: 76, width: 0, height: 0, alignItems: "center", justifyContent: "center" },
});
