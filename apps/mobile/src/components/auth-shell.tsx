import { brandColors, graphiteColors } from "@norte/shared";
import type React from "react";
import { useEffect, useRef } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { AppFlavor } from "@/lib/flavor";

import { Icon, type IconName } from "./kit/Icon";
import { EASE_OUT, useReducedMotion } from "./kit/motion";
import { font } from "./kit/theme";

/** Sign-up steps: customers finish by saving a place (ADR-023); riders go on to registration. */
export function authStepsFor(flavor: AppFlavor): readonly string[] {
  return flavor === "customer" ? ["Phone", "Code", "Location"] : ["Phone", "Code"];
}

type AuthShellProps = {
  /** Short line under the headline, e.g. what the app does. */
  tag: string;
  /** Hero headline; use "\n" to break lines. */
  headline: string;
  /** Step labels for the tracker (see authStepsFor). Omit to hide the tracker. */
  steps?: readonly string[];
  /** Index into `steps`. */
  step?: number;
  /** Shorter hero, for long forms. */
  compact?: boolean;
  /** Illustration on the right of the headline (decorative). */
  heroIcon?: IconName;
  /**
   * Back button at the top left (iOS: pushed screens go back from the top
   * left), labelled with where it goes, e.g. "Home". Replaces the wordmark.
   */
  heroBack?: { label: string; onPress: () => void };
  title: string;
  subtitle: React.ReactNode;
  children: React.ReactNode;
  /** Small print under the form. */
  footnote?: string;
  /** Icon before the small print. */
  footnoteIcon?: IconName;
};

/**
 * Auth layout: a clean Electric Blue hero (wordmark, headline, tag) over a
 * Graphite Navy sheet that holds the step tracker, title and form.
 * Content rises in on mount unless the OS asks for reduced motion.
 */
export function AuthShell({
  tag,
  headline,
  steps,
  step = 0,
  compact,
  heroIcon,
  heroBack,
  title,
  subtitle,
  children,
  footnote,
  footnoteIcon,
}: AuthShellProps) {
  const insets = useSafeAreaInsets();
  const heroIn = useRef(new Animated.Value(0)).current;
  const sheetIn = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;

    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) {
        heroIn.setValue(1);
        sheetIn.setValue(1);
        return;
      }
      const ease = Easing.out(Easing.cubic);
      Animated.stagger(120, [
        Animated.timing(heroIn, { toValue: 1, duration: 520, easing: ease, useNativeDriver: true }),
        Animated.timing(sheetIn, { toValue: 1, duration: 560, easing: ease, useNativeDriver: true }),
      ]).start();
    });

    return () => {
      cancelled = true;
    };
  }, [heroIn, sheetIn]);

  const rise = (v: Animated.Value, distance: number) => ({
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
  });

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        bounces={false}
      >
        <View
          style={[
            styles.hero,
            compact && styles.heroCompact,
            { paddingTop: insets.top + 20, minHeight: insets.top + (compact ? 236 : 300) },
          ]}
        >
          <Animated.View style={[styles.topRow, rise(heroIn, 8)]}>
            {heroBack ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Back to ${heroBack.label}`}
                onPress={heroBack.onPress}
                hitSlop={8}
                style={({ pressed }) => [styles.heroBack, pressed && styles.heroBackPressed]}
              >
                <Icon name="chevron-back" size={22} color={brandColors.white} />
                <Text style={styles.heroBackText} maxFontSizeMultiplier={1.4}>
                  {heroBack.label}
                </Text>
              </Pressable>
            ) : (
              <View style={styles.wordmarkRow}>
                <Text style={styles.wordmark} accessibilityRole="header" maxFontSizeMultiplier={1.2}>
                  norte
                </Text>
                <View style={styles.wordmarkDot} />
              </View>
            )}
          </Animated.View>
          <Animated.View style={[styles.heroBody, rise(heroIn, 16)]}>
            <View style={styles.heroText}>
              <Text style={styles.headline} maxFontSizeMultiplier={1.3} accessibilityRole="header">
                {headline}
              </Text>
              <Text style={styles.tag} maxFontSizeMultiplier={1.6}>
                {tag}
              </Text>
            </View>
            {heroIcon ? (
              <View style={styles.heroArt} importantForAccessibility="no-hide-descendants">
                <View style={styles.heroDisc}>
                  <Icon name={heroIcon} size={40} color={brandColors.graphiteNavy} />
                </View>
              </View>
            ) : null}
          </Animated.View>
        </View>

        <Animated.View
          style={[styles.sheet, { paddingBottom: insets.bottom + 28 }, rise(sheetIn, 40)]}
        >
          {steps ? <StepTracker steps={steps} step={step} /> : null}
          <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={1.6}>
            {title}
          </Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
          {children}
          {footnote ? (
            <View style={styles.footnoteRow}>
              {footnoteIcon ? (
                <Icon name={footnoteIcon} size={16} color={graphiteColors.textMuted} />
              ) : null}
              <Text style={styles.footnote}>{footnote}</Text>
            </View>
          ) : null}
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function StepTracker({ steps, step }: { steps: readonly string[]; step: number }) {
  const reduce = useReducedMotion();
  // The current step's bar fills from the left as the screen arrives.
  const fill = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) {
      fill.setValue(1);
      return;
    }
    fill.setValue(0);
    const anim = Animated.timing(fill, {
      toValue: 1,
      duration: 700,
      delay: 280,
      easing: EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [fill, reduce, step]);

  return (
    <View
      style={styles.tracker}
      accessible
      accessibilityLabel={`Step ${step + 1} of ${steps.length}: ${steps[step]}`}
    >
      {steps.map((label, i) => {
        const done = i < step;
        const current = i === step;
        return (
          <View key={label} style={styles.trackerItem}>
            <View style={styles.trackerBar}>
              {done ? <View style={[StyleSheet.absoluteFill, styles.trackerBarOn]} /> : null}
              {current ? (
                <Animated.View
                  style={[
                    StyleSheet.absoluteFill,
                    styles.trackerBarOn,
                    { transformOrigin: "left", transform: [{ scaleX: fill }] },
                  ]}
                />
              ) : null}
            </View>
            <View style={styles.trackerLabelRow}>
              {done ? <Icon name="checkmark" size={14} color={brandColors.sunsetCoral} /> : null}
              <Text style={[styles.trackerLabel, current && styles.trackerLabelOn]} maxFontSizeMultiplier={1.4}>
                {label}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: brandColors.graphiteNavy,
  },
  scroll: {
    flexGrow: 1,
    backgroundColor: brandColors.electricBlue,
  },
  hero: {
    justifyContent: "space-between",
    backgroundColor: brandColors.electricBlue,
    paddingHorizontal: 24,
    paddingBottom: 60,
    overflow: "hidden",
  },
  heroCompact: {
    paddingBottom: 52,
  },
  // In flow (not absolute) so a long headline grows the hero instead of covering the wordmark.
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  wordmarkRow: {
    flexDirection: "row",
    alignItems: "flex-end",
  },
  heroBack: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    marginLeft: -8,
    paddingRight: 12,
  },
  heroBackPressed: {
    opacity: 0.6,
  },
  heroBackText: {
    fontFamily: font.regular,
    fontSize: 17,
    color: brandColors.white,
  },
  heroBody: {
    marginTop: 28,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 16,
  },
  heroText: {
    flex: 1,
  },
  heroArt: {
    paddingBottom: 4,
  },
  // Same coral disc as the Home promo art, so the mark reads as Norte's.
  heroDisc: {
    width: 84,
    height: 84,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: brandColors.sunsetCoral,
    transform: [{ rotate: "-6deg" }],
    // Soft 3D: lit top rim, warm shade on the lower curve, wide faint drop.
    boxShadow:
      "inset 0 1px 1px rgba(255, 255, 255, 0.45), inset 0 -5px 12px rgba(150, 45, 18, 0.18), 0 18px 34px -18px rgba(18, 20, 31, 0.45)",
  },
  wordmark: {
    fontSize: 26,
    fontFamily: font.extrabold,
    letterSpacing: -1,
    color: brandColors.white,
  },
  wordmarkDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: brandColors.sunsetCoral,
    marginLeft: 4,
    marginBottom: 7,
  },
  tag: {
    marginTop: 12,
    fontSize: 16,
    lineHeight: 22,
    fontFamily: font.medium,
    color: brandColors.lavenderMist,
  },
  headline: {
    fontSize: 38,
    lineHeight: 42,
    fontFamily: font.extrabold,
    letterSpacing: -1.2,
    color: brandColors.white,
  },
  sheet: {
    flexGrow: 1,
    marginTop: -32,
    paddingHorizontal: 24,
    paddingTop: 28,
    backgroundColor: brandColors.graphiteNavy,
    borderTopLeftRadius: 36,
    borderTopRightRadius: 36,
    // Rounded lip: a faint highlight along the top edge and a soft upward shade.
    boxShadow:
      "inset 0 1px 0 rgba(255, 255, 255, 0.07), inset 0 14px 24px -18px rgba(255, 255, 255, 0.08), 0 -12px 30px -18px rgba(18, 20, 31, 0.35)",
  },
  tracker: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 24,
  },
  trackerItem: {
    flex: 1,
  },
  trackerBar: {
    height: 4,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: graphiteColors.raised,
  },
  trackerBarOn: {
    borderRadius: 2,
    backgroundColor: brandColors.sunsetCoral,
  },
  trackerLabelRow: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  trackerLabel: {
    fontSize: 13,
    fontFamily: font.semibold,
    color: graphiteColors.textMuted,
  },
  trackerLabelOn: {
    color: brandColors.white,
  },
  title: {
    fontSize: 28,
    fontFamily: font.bold,
    letterSpacing: -0.5,
    color: brandColors.white,
    marginBottom: 8,
  },
  subtitle: {
    fontFamily: font.regular,
    fontSize: 16,
    lineHeight: 22,
    color: graphiteColors.textSubtle,
    marginBottom: 24,
  },
  footnoteRow: {
    marginTop: 20,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  footnote: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: graphiteColors.textMuted,
  },
});
