import { useEffect, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";

import { Card, color, font, space, staggerDelay, type, useReducedMotion } from "@/components/kit";
import { DURATION, EASE_OUT } from "@/components/kit/motion";
import { pesoFromCentavos } from "@/features/shared/money";

import { WEEKDAYS, bestDay } from "./week-note";

const BAR_ROOM = 88;
const BAR_WIDTH = 24;
/** A day that earned something is always visible, however small next to the best one. */
const BAR_MIN = 6;

/** What the rider earned each day this week. Amounts (whole pesos) on today and the best day only; the rest is read from the bars. */
export function WeekBars({ days, today }: { days: readonly number[]; today: number }) {
  const best = bestDay(days);
  const top = best == null ? 0 : (days[best] ?? 0);
  const spoken = days
    .slice(0, today + 1)
    .map((earned, i) => `${i === today ? "Today" : WEEKDAYS[i]} ${pesoFromCentavos(earned)}`)
    .join(", ");
  return (
    <Card>
      <View style={styles.row} accessible accessibilityLabel={`Earned each day this week. ${spoken}`}>
        {days.map((earned, i) => (
          <View key={WEEKDAYS[i]} style={styles.day}>
            <View style={styles.amountRoom}>
              <Text style={styles.amount} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                {earned > 0 && (i === today || i === best) ? pesoFromCentavos(Math.round(earned / 100) * 100) : " "}
              </Text>
            </View>
            {earned > 0 ? (
              <Bar height={Math.max(BAR_MIN, (earned / top) * BAR_ROOM)} delay={staggerDelay(i, 120)} />
            ) : (
              <View style={[styles.none, i > today && styles.later]} />
            )}
            <Text style={[styles.name, i === today && styles.nameToday]} numberOfLines={1} maxFontSizeMultiplier={1.1}>
              {i === today ? "Today" : WEEKDAYS[i]?.slice(0, 3)}
            </Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

/** Grows up from the baseline once, one day after the other. */
function Bar({ height, delay }: { height: number; delay: number }) {
  const reduce = useReducedMotion();
  const [grown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) {
      grown.setValue(1);
      return;
    }
    const anim = Animated.timing(grown, { toValue: 1, duration: DURATION.enter, delay, easing: EASE_OUT, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [grown, reduce, delay]);
  return (
    <Animated.View
      style={[styles.bar, { height, transform: [{ scaleY: grown.interpolate({ inputRange: [0, 1], outputRange: [0.02, 1] }) }] }]}
    />
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: space.xs,
  },
  day: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
  },
  // Wider than its day, which is narrower than "₱1,240" on small phones.
  amountRoom: {
    width: 64,
    flexShrink: 0,
    alignItems: "center",
  },
  amount: {
    ...type.caption,
    fontFamily: font.bold,
    color: color.text,
    marginBottom: space.xs,
  },
  bar: {
    width: BAR_WIDTH,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    backgroundColor: color.blue,
    transformOrigin: "bottom",
  },
  // No earnings: a mark on the baseline, lighter for the days still to come.
  none: {
    width: BAR_WIDTH,
    height: 3,
    borderRadius: 2,
    backgroundColor: color.textSubtle,
  },
  later: {
    backgroundColor: color.border,
  },
  name: {
    ...type.caption,
    color: color.textMuted,
    marginTop: space.sm,
  },
  nameToday: {
    fontFamily: font.bold,
    color: color.text,
  },
});
