import type React from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "./Icon";
import { usePulse } from "./motion";
import { TOUCH, color, depth, font, radius, space, type } from "./theme";

type AppHeaderProps = {
  title: string;
  /** Small line above the title, e.g. a location or role. */
  eyebrow?: string;
  /** Icon before the eyebrow, e.g. "location" for a delivery place. */
  eyebrowIcon?: React.ComponentProps<typeof Icon>["name"];
  /** Makes the eyebrow + title tappable (shows a chevron), e.g. to change the place. */
  onTitlePress?: () => void;
  /** Spoken label for the tappable title. */
  titleActionLabel?: string;
  /** Element on the right of the title row, e.g. <HeaderBadge>. */
  right?: React.ReactNode;
  onBack?: () => void;
  /** Content inside the dark block under the title (search, stats). */
  children?: React.ReactNode;
};

/** Graphite Navy block with rounded bottom corners. */
export function AppHeader({
  title,
  eyebrow,
  eyebrowIcon,
  onTitlePress,
  titleActionLabel,
  right,
  onBack,
  children,
}: AppHeaderProps) {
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
        <Pressable
          style={({ pressed }) => [styles.titleCol, pressed && styles.pressed]}
          onPress={onTitlePress}
          disabled={!onTitlePress}
          accessibilityRole={onTitlePress ? "button" : undefined}
          accessibilityLabel={onTitlePress ? (titleActionLabel ?? `${eyebrow ?? ""} ${title}`) : undefined}
        >
          {eyebrow ? (
            <View style={styles.eyebrowRow}>
              {eyebrowIcon ? <Icon name={eyebrowIcon} size={14} color={color.coral} /> : null}
              <Text style={styles.eyebrow}>{eyebrow}</Text>
            </View>
          ) : null}
          <View style={styles.titleLine}>
            <Text accessibilityRole="header" style={styles.title} numberOfLines={2} maxFontSizeMultiplier={1.4}>
              {title}
            </Text>
            {onTitlePress ? (
              <View style={styles.titleChevron}>
                <Icon name="chevron-down" size={18} color={color.white} />
              </View>
            ) : null}
          </View>
        </Pressable>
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
  eyebrowRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    marginBottom: space.xs,
  },
  eyebrow: {
    ...type.caption,
    color: color.onGraphiteMuted,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  titleChevron: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.graphiteRaised,
  },
  title: {
    ...type.display,
    flexShrink: 1,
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
    fontFamily: font.extrabold,
    color: color.graphite,
  },
  pressed: {
    opacity: 0.8,
  },
});
