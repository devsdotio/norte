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
  /** Text button at the top right of the hero, e.g. Cancel. */
  heroAction?: { label: string; onPress: () => void };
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
  heroAction,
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
            <View style={styles.wordmarkRow}>
              <Text style={styles.wordmark} accessibilityRole="header">
                norte
              </Text>
              <View style={styles.wordmarkDot} />
            </View>
            {heroAction ? (
              <Pressable
                accessibilityRole="button"
                onPress={heroAction.onPress}
                hitSlop={8}
                style={({ pressed }) => [styles.heroAction, pressed && styles.heroActionPressed]}
              >
                <Text style={styles.heroActionText}>{heroAction.label}</Text>
              </Pressable>
            ) : null}
          </Animated.View>
          <Animated.View style={[styles.heroBody, rise(heroIn, 16)]}>
            <View style={styles.heroText}>
              <Text style={styles.headline}>{headline}</Text>
              <Text style={styles.tag}>{tag}</Text>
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
          <Text accessibilityRole="header" style={styles.title}>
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
            <View style={[styles.trackerBar, (done || current) && styles.trackerBarOn]} />
            <View style={styles.trackerLabelRow}>
              {done ? <Icon name="checkmark" size={14} color={brandColors.sunsetCoral} /> : null}
              <Text style={[styles.trackerLabel, current && styles.trackerLabelOn]}>{label}</Text>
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
  heroAction: {
    minHeight: 44,
    paddingHorizontal: 14,
    justifyContent: "center",
    borderRadius: 999,
    backgroundColor: "rgba(18, 20, 31, 0.22)",
  },
  heroActionPressed: {
    backgroundColor: "rgba(18, 20, 31, 0.36)",
  },
  heroActionText: {
    fontFamily: font.semibold,
    fontSize: 15,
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
    shadowColor: brandColors.graphiteNavy,
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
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
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    shadowColor: brandColors.graphiteNavy,
    shadowOpacity: 0.5,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -8 },
    elevation: 12,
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
    backgroundColor: graphiteColors.raised,
  },
  trackerBarOn: {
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
