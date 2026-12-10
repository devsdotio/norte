import type React from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useSplashCatch } from "../splash/useSplashCatch";
import { Icon } from "./Icon";
import { LogoMark } from "./logo";
import { TOUCH, color, depth, sheen, font, radius, space, type } from "./theme";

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
  /**
   * "blue" = Electric Blue block, as on the sign-in hero; used where a flow
   * continues straight from sign-in (rider registration). Default graphite.
   */
  tone?: "graphite" | "blue";
  /** Element on the right of the title row, e.g. <HeaderBadge>. */
  right?: React.ReactNode;
  onBack?: () => void;
  /** Content inside the dark block under the title (search, stats). */
  children?: React.ReactNode;
  /**
   * The block continues in a <HeaderStrip> pinned by AppScreen's
   * `stickyHeader`: square bottom, no shadow, the strip draws the edge.
   */
  attached?: boolean;
  /**
   * Shows the Norte mark above the title, on a person's home screen. On a cold start straight into this screen (a
   * returning user), the launch splash's emblem flies into it.
   */
  brand?: boolean;
};

/** Brand mark width in the header; about the eyebrow line's height plus a little. */
const BRAND_MARK_WIDTH = 30;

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
  tone = "graphite",
  attached = false,
  brand = false,
}: AppHeaderProps) {
  const blue = tone === "blue";
  const insets = useSafeAreaInsets();
  // Home is not all blue, so the splash's blue fades while its emblem lands here.
  const splash = useSplashCatch("differs", brand);

  return (
    <View
      style={[
        styles.block,
        blue && styles.blockBlue,
        attached && styles.blockAttached,
        { paddingTop: insets.top + space.md },
      ]}
    >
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

      {brand ? (
        <View style={styles.brandRow}>
          <View
            ref={splash.markRef}
            collapsable={false}
            style={!splash.logoShown && styles.hidden}
          >
            <LogoMark variant={blue ? "onBlue" : "onDark"} size={BRAND_MARK_WIDTH} decorative />
          </View>
          <Text style={styles.brandWord} maxFontSizeMultiplier={1.3} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            norte
          </Text>
        </View>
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
              {eyebrowIcon ? <Icon name={eyebrowIcon} size={14} color={blue ? color.white : color.coral} /> : null}
              <Text style={[styles.eyebrow, blue && styles.eyebrowBlue]}>{eyebrow}</Text>
            </View>
          ) : null}
          <View style={styles.titleLine}>
            <Text accessibilityRole="header" style={styles.title} numberOfLines={2} maxFontSizeMultiplier={1.4}>
              {title}
            </Text>
            {onTitlePress ? (
              <View style={[styles.titleChevron, blue && styles.titleChevronBlue]}>
                <Icon name="chevron-down" size={18} color={blue ? color.graphite : color.white} />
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

type HeaderStripProps = {
  /** Match the <AppHeader attached> above it. */
  tone?: "graphite" | "blue";
  children: React.ReactNode;
};

/**
 * Lower part of a split header (e.g. the registration step tracker). Pass it
 * as AppScreen's `stickyHeader` so it stays under the status bar on scroll.
 */
export function HeaderStrip({ tone = "graphite", children }: HeaderStripProps) {
  return <View style={[styles.strip, tone === "blue" && styles.blockBlue]}>{children}</View>;
}

type HeaderBadgeProps = {
  icon: React.ComponentProps<typeof Icon>["name"];
  label: string;
  accessibilityLabel?: string;
  onPress?: () => void;
};

/** Coral pill in the header (the inspo's cart badge). */
export function HeaderBadge({ icon, label, accessibilityLabel, onPress }: HeaderBadgeProps) {
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [pressed && styles.pressed]}
    >
      <View style={styles.badge}>
        <Icon name={icon} size={18} color={color.graphite} />
        <Text style={styles.badgeText}>{label}</Text>
      </View>
    </Pressable>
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
    backgroundImage: sheen.dark,
  },
  blockBlue: {
    backgroundColor: color.blue,
    // Soft blue lip instead of the graphite header's hard black one.
    boxShadow: depth.headerBlue,
  },
  blockAttached: {
    paddingBottom: 0,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    boxShadow: "none",
  },
  strip: {
    backgroundColor: color.graphite,
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    paddingBottom: space.xl,
    borderBottomLeftRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
    boxShadow: depth.header,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginBottom: space.md,
  },
  brandWord: {
    fontFamily: font.extrabold,
    fontSize: 20,
    letterSpacing: -0.4,
    color: color.white,
  },
  hidden: {
    opacity: 0,
  },
  eyebrowBlue: {
    // White on Electric Blue (~5:1); the graphite eyebrow grey is too faint here.
    color: color.white,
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
    boxShadow: depth.tile,
    backgroundImage: sheen.dark,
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
  // On blue the chevron is a small coral chip, like the coral header badge.
  titleChevronBlue: {
    backgroundColor: color.coral,
    boxShadow: depth.coralGlow,
    backgroundImage: sheen.coral,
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
    boxShadow: depth.tile,
    backgroundImage: sheen.dark,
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
    backgroundImage: sheen.coral,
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
