import type React from "react";
import { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { EASE_OUT, useReducedMotion, usePulse } from "./motion";
import { color, depth, font, radius, space, type } from "./theme";

/* ---------- StatusPill ---------- */

type PillTone = "coral" | "graphite" | "muted" | "danger";

/** Small tag ("Promocode Confirmed"). */
export function StatusPill({ label, tone = "coral", icon }: { label: string; tone?: PillTone; icon?: IconName }) {
  const t = PILL[tone];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      {icon ? <Icon name={icon} size={14} color={t.fg} /> : null}
      <Text style={[styles.pillText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

const PILL: Record<PillTone, { bg: string; fg: string }> = {
  coral: { bg: color.coral, fg: color.graphite },
  graphite: { bg: color.graphite, fg: color.white },
  muted: { bg: color.muted, fg: color.textMuted },
  danger: { bg: color.dangerSoft, fg: color.danger },
};

/* ---------- StepProgress ---------- */

type StepProgressProps = {
  steps: readonly string[];
  /** Index of the current step. */
  current: number;
  /** "dark" for use inside a graphite card. */
  tone?: "light" | "dark";
};

/** Horizontal tracker ("Order placed → Headed to pickup → On the way"). */
export function StepProgress({ steps, current, tone = "dark" }: StepProgressProps) {
  const dark = tone === "dark";
  const pct = steps.length > 1 ? (current / (steps.length - 1)) * 100 : 100;
  const reduce = useReducedMotion();
  const fill = useRef(new Animated.Value(0)).current;

  // Sweep the coral fill to the current step (width can't use the native driver).
  useEffect(() => {
    if (reduce) {
      fill.setValue(pct);
      return;
    }
    const anim = Animated.timing(fill, {
      toValue: pct,
      duration: 900,
      delay: 150,
      easing: EASE_OUT,
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [pct, reduce, fill]);

  return (
    <View
      accessible
      accessibilityLabel={`Step ${current + 1} of ${steps.length}: ${steps[current]}`}
    >
      <View style={[styles.track, { backgroundColor: dark ? color.graphiteRaised : color.muted }]}>
        <Animated.View
          style={[
            styles.fill,
            { width: fill.interpolate({ inputRange: [0, 100], outputRange: ["0%", "100%"] }) },
          ]}
        />
        {steps.map((step, i) => (
          <View
            key={step}
            style={[
              styles.node,
              { left: `${steps.length > 1 ? (i / (steps.length - 1)) * 100 : 0}%` },
              { borderColor: dark ? color.graphite : color.card },
              i <= current ? styles.nodeOn : { backgroundColor: dark ? color.graphiteBorder : color.border },
            ]}
          />
        ))}
      </View>
      <View style={styles.labels}>
        {steps.map((step, i) => (
          <Text
            key={step}
            numberOfLines={2}
            style={[
              styles.stepLabel,
              i === 0 && { textAlign: "left" },
              i === steps.length - 1 && { textAlign: "right" },
              { color: dark ? color.onGraphiteMuted : color.textMuted },
              i === current && { color: dark ? color.coral : color.text, fontFamily: font.bold },
            ]}
          >
            {step}
          </Text>
        ))}
      </View>
    </View>
  );
}

/* ---------- SummaryRow ---------- */

/** "Subtotal ........ ₱46.00". `strong` = the total line. */
export function SummaryRow({
  label,
  value,
  strong,
  tone = "light",
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: "light" | "dark";
}) {
  const dark = tone === "dark";
  return (
    <View style={styles.summary}>
      <Text
        style={[
          strong ? styles.summaryStrong : styles.summaryLabel,
          { color: strong ? (dark ? color.white : color.text) : dark ? color.onGraphiteMuted : color.textMuted },
        ]}
      >
        {label}
      </Text>
      <Text
        style={[
          strong ? styles.summaryStrong : styles.summaryValue,
          { color: dark ? color.white : color.text },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

/* ---------- Notice ---------- */

/** Inline message. `danger` for errors (role=alert), `info` otherwise. */
export function Notice({ children, tone = "danger" }: { children: string; tone?: "danger" | "info" }) {
  const danger = tone === "danger";
  return (
    <View
      accessibilityRole={danger ? "alert" : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: danger ? color.dangerSoft : color.card }]}
    >
      <Icon
        name={danger ? "alert-circle" : "information-circle"}
        size={18}
        color={danger ? color.danger : color.blue}
      />
      <Text style={[styles.noticeText, { color: danger ? color.danger : color.text }]}>{children}</Text>
    </View>
  );
}

/* ---------- EmptyState ---------- */

export function EmptyState({
  icon,
  title,
  body,
  loading,
  action,
}: {
  icon: IconName;
  title: string;
  body?: string;
  loading?: boolean;
  action?: React.ReactNode;
}) {
  const pulse = usePulse(!!loading, 1600);
  return (
    <View style={styles.empty}>
      <Animated.View
        style={[
          styles.emptyIcon,
          { transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }] },
        ]}
      >
        {loading ? (
          <ActivityIndicator color={color.coral} />
        ) : (
          <Icon name={icon} size={24} color={color.coral} />
        )}
      </Animated.View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {body ? <Text style={styles.emptyBody}>{body}</Text> : null}
      {action ? <View style={{ marginTop: space.lg, alignSelf: "stretch" }}>{action}</View> : null}
    </View>
  );
}

/* ---------- StatTile ---------- */

/** Figure on the graphite header ("Available float  ₱1,200"). */
export function StatTile({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, accent && { color: color.coral }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

/* ---------- BottomBar ---------- */

/** Floating graphite bar for the screen's one main action ("Check out 2 products"). */
export function BottomBar({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const enter = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduce) {
      enter.setValue(1);
      return;
    }
    Animated.spring(enter, { toValue: 1, delay: 250, useNativeDriver: true, speed: 12, bounciness: 6 }).start();
  }, [reduce, enter]);

  return (
    <Animated.View
      style={[
        styles.bottomBar,
        {
          opacity: enter,
          transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.sm - 4,
  },
  pillText: {
    ...type.caption,
    fontFamily: font.bold,
  },
  track: {
    height: 10,
    borderRadius: 5,
    justifyContent: "center",
    marginHorizontal: 9,
  },
  fill: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 5,
    backgroundColor: color.coral,
  },
  node: {
    position: "absolute",
    width: 18,
    height: 18,
    marginLeft: -9,
    borderRadius: 9,
    borderWidth: 4,
  },
  nodeOn: {
    backgroundColor: color.white,
  },
  labels: {
    flexDirection: "row",
    marginTop: space.md,
    gap: space.xs,
  },
  stepLabel: {
    flex: 1,
    textAlign: "center",
    ...type.caption,
    fontSize: 12,
  },
  summary: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    paddingVertical: space.sm,
    gap: space.md,
  },
  summaryLabel: {
    ...type.body,
    fontSize: 15,
  },
  summaryValue: {
    ...type.body,
    fontSize: 15,
    fontFamily: font.semibold,
  },
  summaryStrong: {
    ...type.section,
  },
  notice: {
    flexDirection: "row",
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.sm,
  },
  noticeText: {
    ...type.caption,
    flex: 1,
  },
  empty: {
    alignItems: "center",
    paddingVertical: space.xxl,
    paddingHorizontal: space.lg,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coralSoft,
    marginBottom: space.md,
  },
  emptyTitle: {
    ...type.label,
    color: color.text,
    textAlign: "center",
  },
  emptyBody: {
    ...type.caption,
    color: color.textMuted,
    textAlign: "center",
    marginTop: space.xs,
  },
  stat: {
    flex: 1,
    minWidth: 0,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: color.graphiteRaised,
    boxShadow: depth.tile,
  },
  statLabel: {
    ...type.caption,
    fontSize: 12,
    color: color.onGraphiteMuted,
  },
  statValue: {
    ...type.title,
    color: color.white,
    marginTop: space.xs,
  },
  bottomBar: {
    borderRadius: radius.md + 2,
    backgroundColor: color.graphite,
    boxShadow: depth.float,
  },
});
