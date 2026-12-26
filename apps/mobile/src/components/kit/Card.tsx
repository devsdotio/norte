import type React from "react";
import { Animated, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { usePressDepth } from "./motion";
import { color, edge, radius, space } from "./theme";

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
  const press = usePressDepth({ sink: 0.985 });
  const surface = [
    styles.card,
    tone === "dark" ? styles.dark : tone === "blue" ? styles.blue : styles.light,
    flush ? null : styles.padded,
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
    boxShadow: edge,
  },
  dark: {
    backgroundColor: color.graphite,
  },
  blue: {
    backgroundColor: color.blue,
  },
  padded: {
    padding: space.lg,
  },
});
