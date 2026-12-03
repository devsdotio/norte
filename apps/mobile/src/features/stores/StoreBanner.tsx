import type React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Icon, color, depth, sheen, type IconName } from "@/components/kit";

import type { Store } from "./data";

const GLOW: Record<Store["tone"], string> = {
  coral: color.coral,
  blue: color.blue,
  graphite: color.lavender,
};

type StoreBannerProps = {
  tone: Store["tone"];
  icon: IconName;
  height: number;
  /** Rounded top corners (card) or square (page header). */
  rounded?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

/**
 * Graphite banner with the store's category drawn as a large, cropped stamp
 * in its tint. Stands in for store photos in the mock-up; deliberately plain
 * (no glow, rings or tilted tiles).
 */
export function StoreBanner({ tone, icon, height, rounded, style, children }: StoreBannerProps) {
  const glow = GLOW[tone];
  return (
    <View style={[styles.banner, { height }, rounded && styles.rounded, style]}>
      <View pointerEvents="none" style={styles.clip} importantForAccessibility="no-hide-descendants">
        <View style={[styles.stamp, { right: -height * 0.14, bottom: -height * 0.22 }]}>
          <Icon name={icon} size={height * 0.95} color={tone === "graphite" ? color.coral : glow} />
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: color.graphite,
    overflow: "hidden",
    backgroundImage: sheen.dark,
  },
  rounded: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  clip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  stamp: {
    position: "absolute",
    opacity: 0.22,
  },
});
