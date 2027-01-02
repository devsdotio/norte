import { useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { useGlide } from "./motion";
import { color, font, radius, space, type } from "./theme";

type Segment<K extends string> = { key: K; label: string; count?: number };

/**
 * Full-width switch between two or three views of one list ("Current · 2 | Past"): equal parts in one grey
 * track, the chosen one in Sunset Coral with graphite text (white on coral is below AA). Uses the row's whole
 * width instead of leaving it empty beside small chips. The coral slides to the new choice.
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
  const [trackWidth, setTrackWidth] = useState(0);
  const index = Math.max(0, segments.findIndex((s) => s.key === value));
  const at = useGlide(index);
  const step = trackWidth > 0 ? (trackWidth - space.xs) / segments.length : 0;
  return (
    <View
      style={styles.track}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
    >
      {step > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.thumb, { width: step - space.xs, transform: [{ translateX: Animated.multiply(at, step) }] }]}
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
            style={[styles.segment, on && step === 0 && styles.segmentOn]}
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
  thumb: {
    position: "absolute",
    top: space.xs,
    bottom: space.xs,
    left: space.xs,
    borderRadius: radius.sm,
    backgroundColor: color.coral,
  },
  // Until the track is measured (the first frame).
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
