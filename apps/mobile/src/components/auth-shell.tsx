import { brandColors, graphiteColors } from "@norte/shared";
import type React from "react";
import { useEffect, useRef } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const AUTH_STEPS = ["Phone", "Code"] as const;

type AuthShellProps = {
  /** Small pill above the headline, e.g. the app flavor. */
  tag: string;
  /** Hero headline; use "\n" to break lines. */
  headline: string;
  /** 0 = phone, 1 = code. */
  step: 0 | 1;
  title: string;
  subtitle: React.ReactNode;
  children: React.ReactNode;
  /** Small print under the form. */
  footnote?: string;
};

/**
 * Auth layout: a clean Electric Blue hero (wordmark, tag, headline) over a
 * Graphite Navy sheet that holds the step tracker, title and form.
 * Content rises in on mount unless the OS asks for reduced motion.
 */
export function AuthShell({
  tag,
  headline,
  step,
  title,
  subtitle,
  children,
  footnote,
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
        <View style={[styles.hero, { paddingTop: insets.top + 20, minHeight: insets.top + 300 }]}>
          <Animated.View style={[styles.wordmarkRow, { top: insets.top + 20 }, rise(heroIn, 8)]}>
            <Text style={styles.wordmark} accessibilityRole="header">
              norte
            </Text>
            <View style={styles.wordmarkDot} />
          </Animated.View>
          <Animated.View style={rise(heroIn, 16)}>
            <View style={styles.tag}>
              <View style={styles.tagDot} />
              <Text style={styles.tagText}>{tag}</Text>
            </View>
            <Text style={styles.headline}>{headline}</Text>
          </Animated.View>
        </View>

        <Animated.View
          style={[styles.sheet, { paddingBottom: insets.bottom + 28 }, rise(sheetIn, 40)]}
        >
          <View style={styles.handle} />
          <StepTracker step={step} />
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
          {children}
          {footnote ? <Text style={styles.footnote}>{footnote}</Text> : null}
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function StepTracker({ step }: { step: 0 | 1 }) {
  return (
    <View
      style={styles.tracker}
      accessible
      accessibilityLabel={`Step ${step + 1} of ${AUTH_STEPS.length}: ${AUTH_STEPS[step]}`}
    >
      {AUTH_STEPS.map((label, i) => {
        const done = i < step;
        const current = i === step;
        return (
          <View key={label} style={styles.trackerItem}>
            <View style={[styles.trackerBar, (done || current) && styles.trackerBarOn]} />
            <Text style={[styles.trackerLabel, current && styles.trackerLabelOn]}>
              {`0${i + 1}  ${label}`}
            </Text>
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
    justifyContent: "flex-end",
    backgroundColor: brandColors.electricBlue,
    paddingHorizontal: 24,
    paddingBottom: 60,
    overflow: "hidden",
  },
  wordmarkRow: {
    position: "absolute",
    left: 24,
    flexDirection: "row",
    alignItems: "flex-end",
  },
  wordmark: {
    fontSize: 26,
    fontWeight: "800",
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
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(18, 20, 31, 0.28)",
    borderWidth: 1,
    borderColor: "rgba(218, 217, 251, 0.25)",
  },
  tagDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: brandColors.sunsetCoral,
  },
  tagText: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: brandColors.white,
  },
  headline: {
    marginTop: 14,
    fontSize: 38,
    lineHeight: 42,
    fontWeight: "800",
    fontStyle: "italic",
    letterSpacing: -1.2,
    color: brandColors.white,
  },
  sheet: {
    flexGrow: 1,
    marginTop: -32,
    paddingHorizontal: 24,
    paddingTop: 12,
    backgroundColor: brandColors.graphiteNavy,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    shadowColor: brandColors.graphiteNavy,
    shadowOpacity: 0.5,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -8 },
    elevation: 12,
  },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: graphiteColors.border,
    marginBottom: 24,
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
  trackerLabel: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.4,
    color: graphiteColors.textMuted,
  },
  trackerLabelOn: {
    color: brandColors.white,
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.5,
    color: brandColors.white,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    lineHeight: 22,
    color: graphiteColors.textSubtle,
    marginBottom: 24,
  },
  footnote: {
    marginTop: 20,
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
    color: graphiteColors.textMuted,
  },
});
