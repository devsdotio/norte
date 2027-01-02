import { brandColors, logoMark } from "@norte/shared";
import type React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { useAuth } from "@/lib/auth-context";

import { LogoMark } from "../kit/logo";
import { FadeIn } from "../kit/motion";
import { font, space, type } from "../kit/theme";

/** Width of the emblem on the splash, in points (~40% of a phone's width). */
export const SPLASH_MARK_WIDTH = 150;
/** Height of the emblem on the splash, from the logo's aspect ratio. */
export const SPLASH_MARK_HEIGHT = SPLASH_MARK_WIDTH / logoMark.aspectRatio;

/**
 * Optical centring. The emblem's filled area is weighted up and to the left of its box: its centroid, measured by
 * rasterising the three paths, is at (632, 553) in the 1472 × 1208 viewBox. Centring the box therefore looks off, so
 * the box is nudged right and down by 60% of that gap (a full correction over-shoots by eye), and the whole emblem
 * sits on the screen's optical centre, a little above the true middle.
 */
const CENTROID = { x: 632 / 1472, y: 553 / 1208 };
const OPTICAL_PULL = 0.6;
const MARK_NUDGE_X = OPTICAL_PULL * (0.5 - CENTROID.x) * SPLASH_MARK_WIDTH;
const MARK_NUDGE_Y = OPTICAL_PULL * (0.5 - CENTROID.y) * SPLASH_MARK_HEIGHT;
const OPTICAL_MIDLINE = "47%";
const OPTICAL_MIDLINE_FRACTION = 0.47;

/** Centre of the emblem's box on a screen of this size, in window points (before any splash transform). */
export function splashMarkCentre(screen: { width: number; height: number }): {
  cx: number;
  cy: number;
} {
  return {
    cx: screen.width / 2 + MARK_NUDGE_X,
    cy: screen.height * OPTICAL_MIDLINE_FRACTION + MARK_NUDGE_Y,
  };
}
/** Where zooms on the splash centre: the emblem's visual centre (the nudge puts its centroid on the midline). */
export const SPLASH_ZOOM_ORIGIN = `50% ${OPTICAL_MIDLINE}`;

/** Shared layout for the static and animated splash: blue page, the emblem alone, optically centred. */
export function SplashLayout({
  mark,
  below,
  background = true,
}: {
  mark: React.ReactNode;
  /** Optional content under the emblem (the wait spinner). */
  below?: React.ReactNode;
  /** Off when the splash overlay draws the blue itself (so it can drop the blue while the emblem flies on). */
  background?: boolean;
}) {
  return (
    <View
      style={[styles.root, !background && styles.bare]}
      accessible
      accessibilityLabel="Norte"
    >
      <View style={styles.markSlot}>{mark}</View>
      {below ? <View style={styles.below}>{below}</View> : null}
    </View>
  );
}

/**
 * The splash's finished frame: used when the animation has already played this session, for waits like the
 * rider gate, and when the OS asks for reduced motion. `showSpinner` fades in a coral spinner under the emblem.
 */
export function SplashFinalFrame({
  showSpinner = false,
  background = true,
}: {
  showSpinner?: boolean;
  background?: boolean;
}) {
  const { waitingForSignal } = useAuth();
  return (
    <SplashLayout
      background={background}
      mark={<LogoMark variant="onBlue" size={SPLASH_MARK_WIDTH} decorative />}
      below={
        showSpinner ? (
          <FadeIn>
            <ActivityIndicator size="small" color={brandColors.sunsetCoral} />
            {waitingForSignal ? (
              <Text style={styles.note} accessibilityLiveRegion="polite">
                No connection. Trying again…
              </Text>
            ) : null}
          </FadeIn>
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: brandColors.electricBlue,
  },
  bare: {
    backgroundColor: "transparent",
  },
  markSlot: {
    position: "absolute",
    left: 0,
    right: 0,
    top: OPTICAL_MIDLINE,
    alignItems: "center",
    // Centre the emblem's visual weight, not its box, on the optical midline.
    transform: [
      { translateX: MARK_NUDGE_X },
      { translateY: -SPLASH_MARK_HEIGHT / 2 + MARK_NUDGE_Y },
    ],
  },
  note: {
    ...type.body,
    fontFamily: font.medium,
    color: brandColors.white,
    marginTop: space.md,
  },
  below: {
    position: "absolute",
    left: 0,
    right: 0,
    top: OPTICAL_MIDLINE,
    marginTop: SPLASH_MARK_HEIGHT / 2 + MARK_NUDGE_Y + space.xxl,
    alignItems: "center",
  },
});
