import type React from "react";
import { Fragment, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { SPRING, useReducedMotion, usePulse } from "./motion";
import { color, font, radius, space, type } from "./theme";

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
  /** Something is happening now (an errand under way): a soft ring breathes around the current step. */
  live?: boolean;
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
export function StepProgress({ steps, current, tone = "dark", live = false }: StepProgressProps) {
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
            <StepNode index={i} state={stateOf(i)} tone={tone} live={live} />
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
              : // Inner padding keeps a gap to the neighbours; small enough that "Documents" fits at 360 wide.
                { left: `${i * slot - slot / 2}%` as const, textAlign: "center" as const, paddingHorizontal: 4 };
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

function StepNode({ index, state, tone, live }: { index: number; state: StepState; tone: StepTone; live: boolean }) {
  const c = STEP_COLORS[tone];
  const reduce = useReducedMotion();
  const done = state === "done";
  const breathing = live && state === "current";
  const pulse = usePulse(breathing);
  // The check pops in when the step finishes in front of the customer; a step already done on open just shows it.
  const [pop] = useState(() => new Animated.Value(done ? 1 : 0));
  useEffect(() => {
    if (reduce || !done) {
      pop.setValue(done ? 1 : 0);
      return;
    }
    const anim = Animated.spring(pop, { toValue: 1, useNativeDriver: true, ...SPRING.select });
    anim.start();
    return () => anim.stop();
  }, [done, reduce, pop]);
  const ring = state === "upcoming" ? c.ring : color.coral;
  return (
    <View style={[styles.stepNode, { backgroundColor: c.track, borderColor: ring }]}>
      {breathing ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.stepHalo,
            {
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] }) }],
            },
          ]}
        />
      ) : null}
      {done ? (
        <Animated.View style={[styles.stepNodeDone, { transform: [{ scale: pop }] }]}>
          <Icon name="checkmark" size={13} color={color.graphite} />
        </Animated.View>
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
  icon,
  saving,
  strong,
  tone = "light",
}: {
  label: string;
  value: string;
  icon?: IconName;
  /** Money off (a voucher): green. */
  saving?: boolean;
  strong?: boolean;
  tone?: "light" | "dark";
}) {
  const dark = tone === "dark";
  const green = saving ? { color: color.success } : null;
  return (
    <View style={[styles.summary, icon && { alignItems: "center" }]}>
      {icon ? (
        <Icon
          name={icon}
          size={18}
          color={saving ? color.success : dark ? color.white : strong ? color.text : color.textMuted}
        />
      ) : null}
      <Text
        style={[
          strong ? styles.summaryStrong : styles.summaryLabel,
          icon && { flex: 1 },
          {
            color: strong
              ? dark
                ? color.white
                : color.text
              : dark
                ? color.onGraphiteMuted
                : color.textMuted,
          },
          green,
        ]}
      >
        {label}
      </Text>
      <Text
        style={[
          strong ? styles.summaryStrong : styles.summaryValue,
          { color: dark ? color.white : color.text },
          green,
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
  art,
  title,
  body,
  loading,
  action,
}: {
  icon: IconName;
  /** A `NorteArt` drawing, shown in place of the icon (and of the spinner when `loading`). */
  art?: React.ReactNode;
  title: string;
  body?: string;
  loading?: boolean;
  action?: React.ReactNode;
}) {
  return (
    <View style={styles.empty}>
      {art ? (
        <View style={styles.emptyArt}>{art}</View>
      ) : (
        <View style={styles.emptyIcon}>
          {loading ? (
            <ActivityIndicator color={color.blue} />
          ) : (
            <Icon name={icon} size={24} color={color.coral} />
          )}
        </View>
      )}
      <Text style={styles.emptyTitle}>{title}</Text>
      {body ? <Text style={styles.emptyBody}>{body}</Text> : null}
      {action ? <View style={{ marginTop: space.lg, alignSelf: "stretch" }}>{action}</View> : null}
    </View>
  );
}

/* ---------- StatTile ---------- */

/**
 * Figure in a header block ("Available float  ₱1,200"). On a blue header (`tone="blue"`) it is a white tile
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
  return (
    <View style={[styles.stat, blue && styles.statOnBlue]} accessible accessibilityLabel={`${label}: ${value}`}>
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
  },
  stepHalo: {
    position: "absolute",
    top: -1.5,
    left: -1.5,
    right: -1.5,
    bottom: -1.5,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: color.coral,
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
  },
  stepLineFill: {
    borderRadius: 2,
    backgroundColor: color.coral,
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
  emptyArt: {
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
  },
  statOnBlue: {
    backgroundColor: color.card,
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
  },
});
