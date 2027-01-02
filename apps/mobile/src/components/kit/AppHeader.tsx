import type React from "react";
import { useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { useSplashCatch } from "../splash/useSplashCatch";
import { useHeaderCollapse, useHeaderPin } from "./AppScreen";
import { HeaderRoute } from "./HeaderRoute";
import { Icon, type IconName } from "./Icon";
import { LogoMark } from "./logo";
import { TOUCH, color, edge, font, radius, space, type, withAlpha } from "./theme";

type AppHeaderProps = {
  title: string;
  /** Small line above the title, e.g. a location or role. */
  eyebrow?: string;
  /** Icon before the eyebrow, e.g. "location" for a delivery place. */
  eyebrowIcon?: React.ComponentProps<typeof Icon>["name"];
  /**
   * With `titleInBrandRow`: colour of the chip's round icon. "info" (blue, default) for a place, "success" for a
   * live state (a rider online), "muted" for an idle one (offline).
   */
  eyebrowIconTone?: "info" | "success" | "muted";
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
  /**
   * Drawn edge to edge behind everything in the block, under the status bar (e.g. the Home map). The block clips it
   * to its edges; the header's own content sits on top.
   */
  background?: React.ReactNode;
  /** With `brand`: the eyebrow + title become a small place button on the logo's row (Home), no big title. */
  titleInBrandRow?: boolean;
  /** With `brand`: drawn at the far end of the logo row, after the place button (e.g. the map's recenter button). */
  brandAside?: React.ReactNode;
  /** One row: Back beside a smaller title. For screens that need their height, e.g. a chat with the keyboard up. */
  compact?: boolean;
};

/** The logo-row chip's round icon, per `eyebrowIconTone`. */
const CHIP_ICON = {
  info: { bg: color.infoSoft, fg: color.blue },
  success: { bg: color.successSoft, fg: color.success },
  muted: { bg: color.muted, fg: color.textMuted },
} as const;

/** Brand mark width in the header; about the eyebrow line's height plus a little. */
const BRAND_MARK_WIDTH = 30;

/**
 * The page's top corners, rounded up against a header like a sheet over it: the header's colour hangs below its bottom
 * edge in the two corners. Content scrolling up under a pinned header fades out there instead of being cut. Last child of the header's own View, which must not clip (`overflow`, hardware layer).
 */
export function HeaderCorners({ tone = "blue" }: { tone?: "graphite" | "blue" }) {
  const r = radius.xl;
  const corner = (
    <Svg width={r} height={r + 1}>
      <Path d={`M0 0H${r}V1A${r} ${r} 0 0 0 0 ${r + 1}Z`} fill={tone === "blue" ? color.blue : color.graphite} />
    </Svg>
  );
  return (
    <View pointerEvents="none" style={styles.corners}>
      <View style={styles.cornerFade} />
      {/* In a View, as on the right: on web a bare Svg is painted under the fade. */}
      <View>{corner}</View>
      <View style={styles.cornerRight}>{corner}</View>
    </View>
  );
}

/** Blue or Graphite Navy block; the page below it starts with rounded top corners (`HeaderCorners`). */
export function AppHeader({
  title,
  eyebrow,
  eyebrowIcon,
  eyebrowIconTone = "info",
  onTitlePress,
  titleActionLabel,
  right,
  onBack,
  children,
  tone = "graphite",
  attached = false,
  brand = false,
  background,
  titleInBrandRow = false,
  brandAside,
  compact = false,
}: AppHeaderProps) {
  const blue = tone === "blue";
  const insets = useSafeAreaInsets();
  // Home is not all blue, so the splash's blue fades while its emblem lands here.
  const splash = useSplashCatch("differs", brand);
  const collapse = useHeaderCollapse();
  const reportPin = useHeaderPin();
  // A pinned header (AppScreen `pinHeader`): Back and the title row stay where they are while the block scrolls up
  // under them, and the lower part slides away beneath a cover in the header's colour. Home's map header (title in the brand row) keeps its own.
  const keepTop = collapse != null && !titleInBrandRow && !background;
  const stay = keepTop ? [styles.onTop, { transform: [{ translateY: collapse }] }] : null;
  const [pinnedHeight, setPinnedHeight] = useState(0);

  return (
    <View style={styles.wrap}>
    <View
      // Here and not on AppScreen's wrapper: the layer clips to its view, which would cut off the corners below it.
      renderToHardwareTextureAndroid
      style={[
        styles.block,
        blue && styles.blockBlue,
        attached && styles.blockAttached,
        background ? styles.blockWithBackground : null,
        compact && styles.blockCompact,
        { paddingTop: insets.top + space.md },
      ]}
    >
      {background ? (
        // In a collapsing header the background stays put, so its top shows in the pinned strip.
        <Animated.View style={[styles.background, collapse ? { transform: [{ translateY: collapse }] } : null]}>
          {background}
        </Animated.View>
      ) : blue && !compact && !attached && !children ? (
        <HeaderRoute />
      ) : null}
      {keepTop && children ? (
        <Animated.View
          style={[
            styles.pinCover,
            blue && styles.blockBlue,
            { height: pinnedHeight, transform: [{ translateY: collapse }] },
          ]}
        />
      ) : null}
      {onBack && !compact ? (
        <Animated.View style={stay}>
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
        </Animated.View>
      ) : null}

      {brand ? (
        <Animated.View style={[styles.brandRow, collapse ? styles.brandRowOnTop : null, collapse ? { transform: [{ translateY: collapse }] } : null]}>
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
          {titleInBrandRow ? (
            <HeaderChip
              icon={eyebrowIcon}
              tone={eyebrowIconTone}
              eyebrow={eyebrow}
              title={title}
              onPress={onTitlePress}
              accessibilityLabel={titleActionLabel}
              heading
            />
          ) : null}
          {brandAside ? <View style={!titleInBrandRow && styles.asideAlone}>{brandAside}</View> : null}
        </Animated.View>
      ) : null}

      {titleInBrandRow && brand ? null : (
      <Animated.View
        style={[styles.titleRow, stay]}
        onLayout={
          reportPin
            ? (e) => {
                const bottom = e.nativeEvent.layout.y + e.nativeEvent.layout.height + space.md;
                setPinnedHeight(bottom);
                reportPin(bottom - insets.top);
              }
            : undefined
        }
      >
        {onBack && compact ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={onBack}
            style={({ pressed }) => [styles.backCompact, pressed && styles.pressed]}
          >
            <Icon name="arrow-back" size={20} color={color.white} />
          </Pressable>
        ) : null}
        <Pressable
          style={({ pressed }) => [styles.titleCol, pressed && styles.pressed]}
          onPress={onTitlePress}
          disabled={!onTitlePress}
          accessibilityRole={onTitlePress ? "button" : undefined}
          accessibilityLabel={onTitlePress ? (titleActionLabel ?? `${eyebrow ?? ""} ${title}`) : undefined}
        >
          {eyebrow ? (
            <View style={[styles.eyebrowRow, compact && styles.eyebrowRowCompact]}>
              {eyebrowIcon ? <Icon name={eyebrowIcon} size={14} color={blue ? color.white : color.coral} /> : null}
              <Text style={[styles.eyebrow, blue && styles.eyebrowBlue]} numberOfLines={compact ? 1 : undefined}>{eyebrow}</Text>
            </View>
          ) : null}
          <View style={styles.titleLine}>
            <Text
              accessibilityRole="header"
              style={[styles.title, compact && styles.titleCompact]}
              numberOfLines={compact ? 1 : 2}
              maxFontSizeMultiplier={1.4}
            >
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
      </Animated.View>
      )}

      {children ? (
        // Over a background (the Home map) empty space lets touches through to it.
        <View style={styles.children} pointerEvents={background ? "box-none" : "auto"}>
          {children}
        </View>
      ) : null}
    </View>
    {attached ? null : <HeaderCorners tone={tone} />}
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
  return (
    <View style={[styles.strip, tone === "blue" && styles.blockBlue]}>
      {children}
      <HeaderCorners tone={tone} />
    </View>
  );
}

type HeaderChipProps = {
  /** Round icon at the start: what the chip is about at a glance. */
  icon?: IconName;
  tone?: "info" | "success" | "muted";
  eyebrow?: string;
  title: string;
  /** Makes it a button with a chevron (e.g. change the place). */
  onPress?: () => void;
  accessibilityLabel?: string;
  /** The screen's title lives in this chip (Home's logo row): announce it as a header. */
  heading?: boolean;
};

/**
 * White chip on a header: a round icon, a small eyebrow and a bold line ("Tier 2 rider / You're online", "Your place /
 * Brgy. Cogon"). Sits in the logo row on Home and in a header's `right` slot elsewhere, so the top-right corner
 * carries the screen's status instead of staying empty.
 */
export function HeaderChip({ icon, tone = "info", eyebrow, title, onPress, accessibilityLabel, heading }: HeaderChipProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : heading ? "header" : "text"}
      accessibilityLabel={accessibilityLabel ?? `${eyebrow ?? ""} ${title}`}
      hitSlop={6}
      style={({ pressed }) => [styles.place, pressed && styles.pressed]}
    >
      {icon ? (
        <View style={[styles.placeIcon, { backgroundColor: CHIP_ICON[tone].bg }]}>
          <Icon name={icon} size={16} color={CHIP_ICON[tone].fg} />
        </View>
      ) : null}
      <View style={styles.placeText}>
        {eyebrow ? (
          <Text style={styles.placeEyebrow} numberOfLines={1} maxFontSizeMultiplier={1.2}>
            {eyebrow}
          </Text>
        ) : null}
        <Text style={styles.placeTitle} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {title}
        </Text>
      </View>
      {onPress ? <Icon name="chevron-down" size={16} color={color.graphite} /> : null}
    </Pressable>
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
  wrap: {
    // Above what follows it outside AppScreen (the chat's messages), so the corners cover it.
    zIndex: 1,
  },
  corners: {
    position: "absolute",
    top: "100%",
    left: 0,
    right: 0,
    // Overlaps the header by a point, so no hairline shows between them.
    marginTop: -1,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  cornerFade: {
    position: "absolute",
    top: 1,
    left: 0,
    right: 0,
    // AppScreen's gap above the content, so nothing is faded before it scrolls.
    height: space.xxl,
    backgroundImage: `linear-gradient(180deg, ${color.background} 0%, ${withAlpha(color.background, 0)} 100%)`,
  },
  cornerRight: {
    transform: [{ scaleX: -1 }],
  },
  block: {
    backgroundColor: color.graphite,
    paddingHorizontal: space.xl,
    paddingBottom: space.xxl,
  },
  blockBlue: {
    backgroundColor: color.blue,
    // Soft blue lip instead of the graphite header's hard black one.
  },
  blockAttached: {
    paddingBottom: 0,
    boxShadow: "none",
  },
  blockCompact: {
    paddingBottom: space.lg,
  },
  strip: {
    backgroundColor: color.graphite,
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    paddingBottom: space.xl,
  },
  place: {
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    maxWidth: 220,
    // Gives way on narrow phones (360), so the button after it stays on screen.
    flexShrink: 1,
    minHeight: 48,
    paddingVertical: space.xs + 2,
    paddingLeft: space.xs + 2,
    paddingRight: space.lg,
    borderRadius: radius.pill,
    backgroundColor: color.white,
    boxShadow: edge,
  },
  placeIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  pinCover: {
    // Over the lower part of the header, under Back and the title (`onTop`).
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1,
    backgroundColor: color.graphite,
  },
  onTop: {
    // Back and the title stay over the lower part of the header, which slides up under them.
    zIndex: 2,
  },
  brandRowOnTop: {
    // Over the content below it when the header has collapsed into a strip.
    zIndex: 2,
  },
  asideAlone: {
    marginLeft: "auto",
  },
  placeText: {
    flexShrink: 1,
  },
  placeEyebrow: {
    ...type.micro,
    letterSpacing: 0.2,
    color: color.textMuted,
  },
  placeTitle: {
    ...type.label,
    fontFamily: font.extrabold,
    lineHeight: 18,
    color: color.graphite,
  },
  blockWithBackground: {
    overflow: "hidden",
  },
  background: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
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
  },
  backCompact: {
    width: TOUCH,
    height: TOUCH,
    alignItems: "center",
    justifyContent: "center",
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
  eyebrowRowCompact: {
    marginBottom: 0,
  },
  eyebrow: {
    ...type.caption,
    color: color.onGraphiteMuted,
  },
  // On blue the chevron is a small coral chip, like the coral header badge.
  titleChevronBlue: {
    backgroundColor: color.coral,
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
  titleCompact: {
    ...type.title,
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
