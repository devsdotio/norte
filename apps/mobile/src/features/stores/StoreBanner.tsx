import type React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Icon, color, depth, type IconName } from "@/components/kit";

import type { Store } from "./data";

const GLOW: Record<Store["tone"], string> = {
  coral: color.coral,
  blue: color.blue,
  graphite: color.onGraphiteMuted,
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
 * Graphite banner with a tinted glow, soft rings and a large tilted icon —
 * stands in for store photos in the mock-up.
 */
export function StoreBanner({ tone, icon, height, rounded, style, children }: StoreBannerProps) {
  const glow = GLOW[tone];
  return (
    <View style={[styles.banner, { height }, rounded && styles.rounded, style]}>
      <View pointerEvents="none" style={styles.clip}>
        <View style={[styles.glow, { backgroundColor: glow, width: height * 1.6, height: height * 1.6, borderRadius: height * 0.8, right: -height * 0.4, top: -height * 0.5 }]} />
        <View style={[styles.ring, { width: height * 1.3, height: height * 1.3, borderRadius: height * 0.65, right: -height * 0.25, top: -height * 0.15 }]} />
        <View style={[styles.ring, { width: height * 0.8, height: height * 0.8, borderRadius: height * 0.4, right: height * 0.02, top: height * 0.1 }]} />
        <View style={[styles.iconDisc, { width: height * 0.62, height: height * 0.62, borderRadius: height * 0.31, right: height * 0.11, top: height * 0.19 }]}>
          <Icon name={icon} size={height * 0.32} color={tone === "graphite" ? color.coral : glow} />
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
  glow: {
    position: "absolute",
    opacity: 0.35,
    filter: "blur(30px)",
  },
  ring: {
    position: "absolute",
    borderWidth: 1,
    borderColor: color.white,
    opacity: 0.08,
  },
  iconDisc: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.graphiteRaised,
    boxShadow: depth.tile,
    transform: [{ rotate: "-12deg" }],
  },
});
