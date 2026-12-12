import { brandColors, graphiteColors, type AppSide } from "@norte/shared";
import { useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./kit/Icon";
import { useReducedMotion } from "./kit/motion";
import { depth, font, radius, space } from "./kit/theme";

const CHOICES: readonly { side: AppSide; icon: IconName; label: string; detail: string }[] = [
  { side: "customer", icon: "bag-handle", label: "Order something", detail: "Pabili and Padeliver in Bogo" },
  { side: "rider", icon: "bicycle", label: "Ride and earn", detail: "Run errands near you" },
];

/** The welcome screen's two choices (F1.14), equal in weight: nothing is preselected and one tap decides. */
export function SideChoice({ onChoose }: { onChoose: (side: AppSide) => void }) {
  return (
    <View style={styles.list}>
      {CHOICES.map((c) => (
        <ChoiceCard key={c.side} {...c} onPress={() => onChoose(c.side)} />
      ))}
    </View>
  );
}

function ChoiceCard({
  side,
  icon,
  label,
  detail,
  onPress,
}: (typeof CHOICES)[number] & { onPress: () => void }) {
  const reduce = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const pressTo = (toValue: number) => {
    if (reduce) return;
    Animated.spring(scale, { toValue, useNativeDriver: true, speed: 40, bounciness: 0 }).start();
  };
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${detail}`}
        onPress={onPress}
        onPressIn={() => pressTo(0.98)}
        onPressOut={() => pressTo(1)}
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      >
        <View style={[styles.tile, side === "customer" ? styles.tileOrder : styles.tileRide]}>
          <Icon
            name={icon}
            size={26}
            color={side === "customer" ? brandColors.graphiteNavy : brandColors.white}
          />
        </View>
        <View style={styles.text}>
          <Text style={styles.label} maxFontSizeMultiplier={1.6}>
            {label}
          </Text>
          <Text style={styles.detail} maxFontSizeMultiplier={1.6}>
            {detail}
          </Text>
        </View>
        <Icon name="chevron-forward" size={20} color={graphiteColors.textMuted} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: space.md,
  },
  card: {
    minHeight: 88,
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: graphiteColors.border,
    backgroundColor: graphiteColors.raised,
  },
  cardPressed: {
    borderColor: graphiteColors.textMuted,
  },
  tile: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  tileOrder: {
    backgroundColor: brandColors.sunsetCoral,
    boxShadow: depth.buttonAccent,
  },
  tileRide: {
    backgroundColor: brandColors.electricBlue,
    boxShadow: depth.buttonBlue,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontFamily: font.bold,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.2,
    color: brandColors.white,
  },
  detail: {
    fontFamily: font.regular,
    fontSize: 15,
    lineHeight: 20,
    color: graphiteColors.textSubtle,
  },
});
