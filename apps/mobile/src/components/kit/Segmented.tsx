import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { DURATION, EASE_OUT, useReducedMotion } from "./motion";
import { color, font, radius, space, type } from "./theme";

type Segment<K extends string> = { key: K; label: string; count?: number };

/**
 * Full-width switch between two or three views of one list ("Current · 2 | Past"): equal parts in one grey
 * track, the chosen one in Sunset Coral with graphite text (white on coral is below AA). Uses the row's whole
 * width instead of leaving it empty beside small chips.
 */
export function Segmented<K extends string>({
  segments,
  value,
  onChange,
  accessibilityLabel,
}: {
  segments: readonly Segment<K>[];
  value: K;
  onChange: (key: K) => void;
  accessibilityLabel?: string;
}) {
  const reduce = useReducedMotion();
  const index = Math.max(0, segments.findIndex((s) => s.key === value));
  const [trackWidth, setTrackWidth] = useState(0);
  const width = (trackWidth - space.xs * 2 - space.xs * (segments.length - 1)) / segments.length;
  const [at] = useState(() => new Animated.Value(index));
  const shown = useRef(index);

  useEffect(() => {
    if (shown.current === index) return;
    shown.current = index;
    if (reduce) {
      at.setValue(index);
      return;
    }
    Animated.timing(at, { toValue: index, duration: DURATION.base, easing: EASE_OUT, useNativeDriver: true }).start();
  }, [index, reduce, at]);

  return (
    <View
      style={styles.track}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
    >
      {trackWidth > 0 ? (
        // The coral part slides to the chosen segment.
        <Animated.View
          pointerEvents="none"
          style={[styles.slider, { width, transform: [{ translateX: Animated.multiply(at, width + space.xs) }] }]}
        />
      ) : null}
      {segments.map((s) => {
        const on = s.key === value;
        return (
          <Pressable
            key={s.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={s.count ? `${s.label}, ${s.count}` : s.label}
            onPress={() => onChange(s.key)}
            style={[styles.segment, on && trackWidth === 0 && styles.segmentOn]}
          >
            <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
              {s.label}
            </Text>
            {s.count ? (
              <View style={[styles.count, on && styles.countOn]}>
                <Text style={[styles.countText, on && styles.countTextOn]}>{s.count}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    padding: space.xs,
    gap: space.xs,
    borderRadius: radius.md,
    backgroundColor: color.muted,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    borderRadius: radius.sm,
  },
  slider: {
    position: "absolute",
    top: space.xs,
    bottom: space.xs,
    left: space.xs,
    borderRadius: radius.sm,
    backgroundColor: color.coral,
  },
  segmentOn: {
    backgroundColor: color.coral,
  },
  label: { ...type.label, color: color.textMuted },
  labelOn: { fontFamily: font.bold, color: color.graphite },
  count: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.border,
  },
  countOn: { backgroundColor: color.graphite },
  countText: { ...type.micro, letterSpacing: 0, color: color.textMuted },
  countTextOn: { color: color.white },
});
