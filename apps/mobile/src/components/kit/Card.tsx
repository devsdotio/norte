import type React from "react";
import { Animated, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { flatSurface, useFlat } from "./flat";
import { usePressDepth } from "./motion";
import { color, depth, sheen, radius, space } from "./theme";

type CardProps = {
  children: React.ReactNode;
  /**
   * "dark" = Graphite Navy card (highlights). "blue" = Electric Blue card,
   * the brand's tracking surface (the customer's live errand status).
   */
  tone?: "light" | "dark" | "blue";
  /** Remove inner padding, e.g. for a list of rows. */
  flush?: boolean;
  /** Makes the whole card a button that tilts toward the finger. */
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

export function Card({ children, tone = "light", flush, onPress, accessibilityLabel, style }: CardProps) {
  const flat = useFlat();
  const press = usePressDepth({ maxTilt: flat ? 0 : 3, sink: 0.985 });
  const surface = [
    styles.card,
    tone === "dark" ? styles.dark : tone === "blue" ? styles.blue : styles.light,
    flush ? null : styles.padded,
    flat && flatSurface,
    flat && tone === "light" && styles.flatEdge,
    style,
  ];

  if (!onPress) {
    return <View style={surface}>{children}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      onLayout={press.onLayout}
    >
      <Animated.View style={[surface, press.style]}>{children}</Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
  },
  light: {
    backgroundColor: color.card,
    boxShadow: depth.card,
    backgroundImage: sheen.light,
  },
  dark: {
    backgroundColor: color.graphite,
    boxShadow: depth.darkCard,
    backgroundImage: sheen.dark,
  },
  blue: {
    backgroundColor: color.blue,
    boxShadow: depth.buttonBlue,
    backgroundImage: sheen.blue,
  },
  flatEdge: {
    borderWidth: 1,
    borderColor: color.border,
  },
  padded: {
    padding: space.lg,
  },
});
