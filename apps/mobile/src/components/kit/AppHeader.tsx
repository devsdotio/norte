import type React from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "./Icon";
import { usePulse } from "./motion";
import { TOUCH, color, depth, radius, space, type } from "./theme";

type AppHeaderProps = {
  title: string;
  /** Small line above the title, e.g. a location or role. */
  eyebrow?: string;
  /** Element on the right of the title row, e.g. <HeaderBadge>. */
  right?: React.ReactNode;
  onBack?: () => void;
  /** Content inside the dark block under the title (search, stats). */
  children?: React.ReactNode;
};

/** Graphite Navy block with rounded bottom corners. */
export function AppHeader({ title, eyebrow, right, onBack, children }: AppHeaderProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.block, { paddingTop: insets.top + space.md }]}>
      <HeaderGlow />
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={onBack}
          hitSlop={8}
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <Icon name="arrow-back" size={18} color={color.white} />
          <Text style={styles.backText}>Back</Text>
        </Pressable>
      ) : null}

      <View style={styles.titleRow}>
        <View style={styles.titleCol}>
          {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
          <Text accessibilityRole="header" style={styles.title} numberOfLines={2}>
            {title}
          </Text>
        </View>
        {right}
      </View>

      {children ? <View style={styles.children}>{children}</View> : null}
    </View>
  );
}

type HeaderBadgeProps = {
  icon: React.ComponentProps<typeof Icon>["name"];
  label: string;
  accessibilityLabel?: string;
  onPress?: () => void;
};

/** Coral pill in the header (the inspo's cart badge). */
export function HeaderBadge({ icon, label, accessibilityLabel, onPress }: HeaderBadgeProps) {
  const pulse = usePulse(true, 2400);
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [pressed && styles.pressed]}
    >
      <Animated.View
        style={[
          styles.badge,
          { transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] }) }] },
        ]}
      >
        <Icon name={icon} size={18} color={color.graphite} />
        <Text style={styles.badgeText}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

/** Soft blue glow and rings in the header's top-right corner (decorative). */
function HeaderGlow() {
  return (
    <View pointerEvents="none" style={styles.glowClip} importantForAccessibility="no-hide-descendants">
      <View style={styles.glow} />
      <View style={[styles.ring, { width: 260, height: 260, borderRadius: 130, right: -110, top: -120 }]} />
      <View style={[styles.ring, { width: 170, height: 170, borderRadius: 85, right: -60, top: -70 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    backgroundColor: color.graphite,
    paddingHorizontal: space.xl,
    paddingBottom: space.xxl,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
    boxShadow: depth.header,
  },
  glowClip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
  },
  glow: {
    position: "absolute",
    right: -80,
    top: -90,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: color.blue,
    opacity: 0.22,
    filter: "blur(40px)",
  },
  ring: {
    position: "absolute",
    borderWidth: 1,
    borderColor: color.white,
    opacity: 0.06,
  },
  back: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: space.xs,
    minHeight: 36,
    paddingHorizontal: space.md,
    marginBottom: space.lg,
    borderRadius: radius.sm,
    backgroundColor: color.graphiteRaised,
  },
  backText: {
    ...type.label,
    color: color.white,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
  },
  eyebrow: {
    ...type.caption,
    color: color.onGraphiteMuted,
    marginBottom: space.xs,
  },
  title: {
    ...type.display,
    color: color.white,
  },
  children: {
    marginTop: space.xl,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: TOUCH,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: color.coral,
    boxShadow: depth.coralGlow,
  },
  badgeText: {
    ...type.label,
    fontWeight: "800",
    color: color.graphite,
  },
  pressed: {
    opacity: 0.8,
  },
});
