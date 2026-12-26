import { Pressable, StyleSheet, Text, View } from "react-native";

import { flatSurface, useFlat } from "./flat";
import { color, depth, font, radius, sheen, space, type } from "./theme";

type Segment<K extends string> = { key: K; label: string; count?: number };

/**
 * Full-width switch between two or three views of one list ("Current · 2 | Past"): equal parts in one recessed
 * track, the chosen one raised in Sunset Coral with graphite text (white on coral is below AA). Uses the row's whole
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
  const flat = useFlat();
  return (
    <View style={[styles.track, flat && flatSurface]} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {segments.map((s) => {
        const on = s.key === value;
        return (
          <Pressable
            key={s.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={s.count ? `${s.label}, ${s.count}` : s.label}
            onPress={() => onChange(s.key)}
            style={[styles.segment, on && styles.segmentOn, flat && flatSurface]}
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
    boxShadow: depth.well,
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
  segmentOn: {
    backgroundColor: color.coral,
    boxShadow: depth.buttonAccent,
    backgroundImage: sheen.coral,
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
