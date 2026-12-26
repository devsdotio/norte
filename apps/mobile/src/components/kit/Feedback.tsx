import type React from "react";
import { Fragment, useEffect, useRef } from "react";
import { ActivityIndicator, Animated, StyleSheet, Text, View } from "react-native";

import { flatSurface, useFlat } from "./flat";
import { Icon, type IconName } from "./Icon";
import { SPRING, useReducedMotion } from "./motion";
import { color, depth, sheen, font, radius, space, type } from "./theme";

/* ---------- StatusPill ---------- */

type PillTone = "coral" | "blue" | "graphite" | "muted" | "danger" | "success" | "info" | "warning";

/**
 * Small tag ("Promocode Confirmed") or a highlighted key fact on a card (a price, a budget). Soft tones (`success`,
 * `info`, `warning`, `muted`, `danger`) are a tint with AA ink (`uiTone`); `size="lg"` is for the card's one price.
 */
export function StatusPill({
  label,
  tone = "coral",
  icon,
  size = "md",
  accessibilityLabel,
}: {
  label: string;
  tone?: PillTone;
  icon?: IconName;
  size?: "md" | "lg";
  accessibilityLabel?: string;
}) {
  const t = PILL[tone];
  const lg = size === "lg";
  return (
    <View
      style={[styles.pill, lg && styles.pillLg, { backgroundColor: t.bg }]}
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
    >
      {icon ? <Icon name={icon} size={lg ? 18 : 14} color={t.fg} /> : null}
      <Text style={[styles.pillText, lg && styles.pillTextLg, { color: t.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const PILL: Record<PillTone, { bg: string; fg: string }> = {
  coral: { bg: color.coral, fg: color.graphite },
  blue: { bg: color.blue, fg: color.white },
  graphite: { bg: color.graphite, fg: color.white },
  muted: { bg: color.muted, fg: color.textMuted },
  danger: { bg: color.dangerSoft, fg: color.danger },
  success: { bg: color.successSoft, fg: color.success },
  info: { bg: color.infoSoft, fg: color.infoInk },
  warning: { bg: color.warningSoft, fg: color.warning },
};

/* ---------- StepProgress ---------- */

type StepProgressProps = {
  steps: readonly string[];
  /** Index of the current step; `steps.length` when every step is done. */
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
 *
 * The track spans the full width, so the first node lines up with the text
 * above it and the last with the right edge. Labels sit under their nodes:
 * the first starts at the left edge, the last ends at the right, the middle
 * ones are centred, and each wraps to two lines instead of spilling.
 */
export function StepProgress({ steps, current, tone = "dark" }: StepProgressProps) {
  const c = STEP_COLORS[tone];
  const stateOf = (i: number) => (i < current ? "done" : i === current ? "current" : "upcoming") as StepState;
  const lastIndex = steps.length - 1;
  return (
    <View
      accessible
      accessibilityLabel={
        current >= steps.length
          ? `All ${steps.length} steps done`
          : `Step ${current + 1} of ${steps.length}: ${steps[current]}`
      }
    >
      <View style={styles.stepTrack}>
        {steps.map((name, i) => (
          <Fragment key={name}>
            <StepNode index={i} state={stateOf(i)} tone={tone} />
            {/* The line out of a step is full once that step is done. */}
            {i < lastIndex ? <StepLine on={stateOf(i) === "done"} track={c.track} /> : null}
          </Fragment>
        ))}
      </View>
      <StepLabels steps={steps} stateOf={stateOf} tone={tone} />
    </View>
  );
}

/** Smallest box a label gets, so one word ("Delivered", "Documents") is never split. */
const STEP_LABEL_MIN = 64;
const STEP_NODE = 24;

/**
 * Labels placed by percentage under their nodes, so they are right from the
 * first frame at any width: centred on the node, the first pinned to the left
 * edge and the last to the right. The row is inset by half a node, so node i
 * sits at i / (n - 1) of it. A hidden copy of the longest label sets the height.
 */
function StepLabels({
  steps,
  stateOf,
  tone,
}: {
  steps: readonly string[];
  stateOf: (i: number) => StepState;
  tone: StepTone;
}) {
  const c = STEP_COLORS[tone];
  const lastIndex = steps.length - 1;
  const slot = lastIndex > 0 ? 100 / lastIndex : 100;
  const box = { width: `${slot}%` as const, minWidth: STEP_LABEL_MIN };
  const longest = steps.reduce((a, b) => (b.length > a.length ? b : a), "");
  return (
    <View style={styles.stepLabels}>
      <Text
        aria-hidden
        numberOfLines={2}
        maxFontSizeMultiplier={1.3}
        style={[styles.stepLabel, styles.stepLabelSizer, box, { fontFamily: font.bold }]}
      >
        {longest}
      </Text>
      {steps.map((name, i) => {
        const state = stateOf(i);
        const place =
          i === 0
            ? { left: -STEP_NODE / 2, textAlign: "left" as const }
            : i === lastIndex
              ? { right: -STEP_NODE / 2, textAlign: "right" as const }
              : // Inner padding keeps a gap to the neighbours: a tight label wraps instead of touching.
                { left: `${i * slot - slot / 2}%` as const, textAlign: "center" as const, paddingHorizontal: 8 };
        return (
          <Text
            key={name}
            numberOfLines={2}
            maxFontSizeMultiplier={1.3}
            style={[
              styles.stepLabel,
              styles.stepLabelPlaced,
              box,
              place,
              { color: c.label, opacity: tone === "blue" && state !== "current" ? 0.85 : 1 },
              state === "current" && { color: c.labelOn, fontFamily: font.bold },
            ]}
          >
            {name}
          </Text>
        );
      })}
    </View>
  );
}

type StepState = "done" | "current" | "upcoming";

/** The line between two nodes; fills from the left when `on`. */
function StepLine({ on, track }: { on: boolean; track: string }) {
  const reduce = useReducedMotion();
  const fill = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    const to = on ? 1 : 0;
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
  }, [on, reduce, fill]);

  return (
    <View style={[styles.stepLine, { backgroundColor: track }]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.stepLineFill,
          { transformOrigin: "left", transform: [{ scaleX: fill }] },
        ]}
      />
    </View>
  );
}

function StepNode({ index, state, tone }: { index: number; state: StepState; tone: StepTone }) {
  const c = STEP_COLORS[tone];
  const ring = state === "upcoming" ? c.ring : color.coral;
  return (
    <View style={[styles.stepNode, { backgroundColor: c.track, borderColor: ring }]}>
      {state === "done" ? (
        <View style={styles.stepNodeDone}>
          <Icon name="checkmark" size={13} color={color.graphite} />
        </View>
      ) : (
        <Text
          style={[styles.stepNum, { color: state === "current" ? c.numOn : c.num }]}
          maxFontSizeMultiplier={1.2}
        >
          {index + 1}
        </Text>
      )}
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
  const flat = useFlat();
  return (
    <View
      accessibilityRole={danger ? "alert" : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: danger ? color.dangerSoft : color.lavenderSoft }, flat && flatSurface]}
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
  const flat = useFlat();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, flat && flatSurface]}>
        {loading ? (
          <ActivityIndicator color={color.blue} />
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

/**
 * Figure in a header block ("Available float  ₱1,200"). On a blue header (`tone="blue"`) it is a raised white tile
 * with graphite text; `accent` is then Electric Blue (coral on white is below AA for a figure).
 */
export function StatTile({
  label,
  value,
  accent,
  tone = "graphite",
  icon,
}: {
  label: string;
  value: string;
  accent?: boolean;
  tone?: "graphite" | "blue";
  /** Small badge beside the label; coral when `accent` (something needs the rider). */
  icon?: IconName;
}) {
  const blue = tone === "blue";
  const flat = useFlat();
  return (
    <View style={[styles.stat, blue && styles.statOnBlue, flat && flatSurface]} accessible accessibilityLabel={`${label}: ${value}`}>
      <View style={styles.statHead}>
        <Text style={[styles.statLabel, blue && styles.statLabelOnBlue, styles.statLabelFlex]} numberOfLines={2}>
          {label}
        </Text>
        {icon ? (
          <View
            style={[
              styles.statBadge,
              blue ? styles.statBadgeOnBlue : styles.statBadgeOnDark,
              accent && styles.statBadgeAccent,
              flat && flatSurface,
            ]}
          >
            <Icon
              name={icon}
              size={16}
              color={accent ? color.graphite : blue ? color.blue : color.white}
            />
          </View>
        ) : null}
      </View>
      <Text
        style={[
          styles.statValue,
          blue && styles.statValueOnBlue,
          accent && { color: blue ? color.blue : color.coral },
        ]}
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
  pillLg: {
    paddingHorizontal: space.md + 2,
    paddingVertical: space.xs + 2,
    borderRadius: radius.sm,
  },
  pillText: {
    ...type.caption,
    fontFamily: font.bold,
  },
  pillTextLg: {
    ...type.section,
    fontFamily: font.extrabold,
  },
  stepTrack: {
    flexDirection: "row",
    alignItems: "center",
  },
  stepLabels: {
    marginTop: 6,
    marginHorizontal: 12, // half a node: node i sits at i / (n - 1) of this row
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
    ...type.caption,
    fontSize: 12,
    lineHeight: 15,
  },
  // Takes up the row's height in the layout; never seen.
  stepLabelSizer: {
    opacity: 0,
  },
  stepLabelPlaced: {
    position: "absolute",
    top: 0,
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
  statOnBlue: {
    backgroundColor: color.card,
    boxShadow: depth.chip,
    backgroundImage: sheen.light,
  },
  statLabel: {
    ...type.caption,
    color: color.onGraphiteMuted,
  },
  statHead: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.sm,
  },
  statLabelFlex: {
    flex: 1,
    minWidth: 0,
  },
  statBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  statBadgeOnBlue: {
    backgroundColor: color.infoSoft,
  },
  statBadgeOnDark: {
    backgroundColor: color.graphite,
  },
  statBadgeAccent: {
    backgroundColor: color.coral,
    boxShadow: depth.buttonAccent,
    backgroundImage: sheen.coral,
  },
  statLabelOnBlue: {
    color: color.textMuted,
  },
  statValueOnBlue: {
    color: color.text,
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
