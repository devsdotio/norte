import type React from "react";
import { useEffect, useRef } from "react";
import { ActivityIndicator, Animated, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { SPRING, useReducedMotion } from "./motion";
import { color, depth, sheen, font, radius, space, type } from "./theme";

/* ---------- StatusPill ---------- */

type PillTone = "coral" | "blue" | "graphite" | "muted" | "danger";

/** Small tag ("Promocode Confirmed"). */
export function StatusPill({
  label,
  tone = "coral",
  icon,
}: {
  label: string;
  tone?: PillTone;
  icon?: IconName;
}) {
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
  blue: { bg: color.blue, fg: color.white },
  graphite: { bg: color.graphite, fg: color.white },
  muted: { bg: color.muted, fg: color.textMuted },
  danger: { bg: color.dangerSoft, fg: color.danger },
};

/* ---------- StepProgress ---------- */

type StepProgressProps = {
  steps: readonly string[];
  /** Index of the current step. */
  current: number;
  /** "dark" inside a graphite block, "blue" on an Electric Blue header, "light" on cards. */
  tone?: "light" | "dark" | "blue";
};

type StepTone = NonNullable<StepProgressProps["tone"]>;

/** Track, rings and text per surface (all from the palette; text kept at AA). */
const STEP_COLORS: Record<
  StepTone,
  { track: string; ring: string; num: string; numOn: string; label: string; labelOn: string }
> = {
  dark: {
    track: color.graphiteRaised,
    ring: color.graphiteBorder,
    num: color.onGraphiteMuted,
    numOn: color.white,
    label: color.onGraphiteMuted,
    labelOn: color.white,
  },
  blue: {
    track: "rgba(18, 20, 31, 0.28)",
    ring: "rgba(255, 255, 255, 0.55)",
    num: color.white,
    numOn: color.white,
    label: color.white,
    labelOn: color.white,
  },
  light: {
    track: color.muted,
    ring: color.border,
    num: color.textSubtle,
    numOn: color.text,
    label: color.textMuted,
    labelOn: color.text,
  },
};

/**
 * Stepper, same language as sign-in: each step is a numbered node on the
 * line; finished steps show a check and a full line, the current node is
 * ringed. The line into the current step springs full when it is reached.
 */
export function StepProgress({ steps, current, tone = "dark" }: StepProgressProps) {
  return (
    <View
      style={styles.stepper}
      accessible
      accessibilityLabel={`Step ${current + 1} of ${steps.length}: ${steps[current]}`}
    >
      {steps.map((name, i) => (
        <StepNode
          key={name}
          index={i}
          name={name}
          last={i === steps.length - 1}
          state={i < current ? "done" : i === current ? "current" : "upcoming"}
          tone={tone}
        />
      ))}
    </View>
  );
}

function StepNode({
  index,
  name,
  last,
  state,
  tone,
}: {
  index: number;
  name: string;
  last: boolean;
  state: "done" | "current" | "upcoming";
  tone: StepTone;
}) {
  const c = STEP_COLORS[tone];
  const reduce = useReducedMotion();
  const done = state === "done";
  const fill = useRef(new Animated.Value(done ? 1 : 0)).current;
  useEffect(() => {
    const to = done ? 1 : 0;
    if (reduce) {
      fill.setValue(to);
      return;
    }
    const anim = Animated.spring(fill, {
      toValue: to,
      useNativeDriver: true,
      stiffness: 220,
      damping: 22,
      mass: 1,
    });
    anim.start();
    return () => anim.stop();
  }, [done, reduce, fill]);

  const track = c.track;
  const ring = state === "upcoming" ? c.ring : color.coral;
  return (
    <View style={[styles.stepCol, last && styles.stepColLast]}>
      <View style={styles.stepRow}>
        <View style={[styles.stepNode, { backgroundColor: track, borderColor: ring }]}>
          {done ? (
            <View style={styles.stepNodeDone}>
              <Icon name="checkmark" size={13} color={color.graphite} />
            </View>
          ) : (
            <Text
              style={[
                styles.stepNum,
                { color: state === "current" ? c.numOn : c.num },
              ]}
              maxFontSizeMultiplier={1.2}
            >
              {index + 1}
            </Text>
          )}
        </View>
        {last ? null : (
          <View style={[styles.stepLine, { backgroundColor: track }]}>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                styles.stepLineFill,
                { transformOrigin: "left", transform: [{ scaleX: fill }] },
              ]}
            />
          </View>
        )}
      </View>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
        style={[
          styles.stepLabel,
          { color: c.label, opacity: tone === "blue" && state !== "current" ? 0.85 : 1 },
          state === "current" && { color: c.labelOn, fontFamily: font.bold },
        ]}
      >
        {name}
      </Text>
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
          {
            color: strong
              ? dark
                ? color.white
                : color.text
              : dark
                ? color.onGraphiteMuted
                : color.textMuted,
          },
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
export function Notice({
  children,
  tone = "danger",
}: {
  children: string;
  tone?: "danger" | "info";
}) {
  const danger = tone === "danger";
  return (
    <View
      accessibilityRole={danger ? "alert" : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: danger ? color.dangerSoft : color.lavenderSoft }]}
    >
      <Icon
        name={danger ? "alert-circle" : "information-circle"}
        size={18}
        color={danger ? color.danger : color.blue}
      />
      <Text style={[styles.noticeText, { color: danger ? color.danger : color.text }]}>
        {children}
      </Text>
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
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        {loading ? (
          <ActivityIndicator color={color.coral} />
        ) : (
          <Icon name={icon} size={24} color={color.coral} />
        )}
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {body ? <Text style={styles.emptyBody}>{body}</Text> : null}
      {action ? <View style={{ marginTop: space.lg, alignSelf: "stretch" }}>{action}</View> : null}
    </View>
  );
}

/* ---------- StatTile ---------- */

/** Figure on the graphite header ("Available float  ₱1,200"). */
export function StatTile({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text
        style={[styles.statValue, accent && { color: color.coral }]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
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
    Animated.spring(enter, {
      toValue: 1,
      delay: 250,
      useNativeDriver: true,
      ...SPRING.settle,
    }).start();
  }, [reduce, enter]);

  return (
    <Animated.View
      style={[
        styles.bottomBar,
        {
          opacity: enter,
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) },
          ],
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
  stepper: {
    flexDirection: "row",
  },
  stepCol: {
    flex: 1,
    minWidth: 0,
  },
  // The last node has no line after it, so it only needs its own width.
  // Longhands, not `flex: 0`: on web that becomes a zero flex-basis, the
  // column collapses and step 5 and its label spill off the edge.
  stepColLast: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: "auto",
    alignItems: "flex-start",
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  stepNode: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "inset 0 1px 2px rgba(0, 0, 0, 0.25)",
  },
  stepNodeDone: {
    position: "absolute",
    top: -1.5,
    left: -1.5,
    right: -1.5,
    bottom: -1.5,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coral,
    backgroundImage: sheen.coral,
    boxShadow: depth.coralGlow,
  },
  stepNum: {
    fontSize: 11,
    fontFamily: font.bold,
  },
  stepLine: {
    flex: 1,
    height: 4,
    marginHorizontal: 4,
    borderRadius: 2,
    overflow: "hidden",
    boxShadow: "inset 0 1px 2px rgba(0, 0, 0, 0.2)",
  },
  stepLineFill: {
    borderRadius: 2,
    backgroundColor: color.coral,
    backgroundImage: sheen.coral,
  },
  stepLabel: {
    marginTop: 6,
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
    boxShadow: depth.chip,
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
    boxShadow: depth.chip,
    backgroundImage: sheen.light,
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
    backgroundImage: sheen.dark,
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
    backgroundImage: sheen.light,
  },
});
