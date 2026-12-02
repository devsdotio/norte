import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { TOUCH, color, font, radius, space, type, depth, sheen } from "@/components/kit";

type OnlineToggleProps = {
  online: boolean;
  busy: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
};

/** Header pill: coral "Online" / graphite "Offline". One tap toggles. */
export function OnlineToggle({ online, busy, disabled, onChange }: OnlineToggleProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel="Online"
      accessibilityState={{ checked: online, disabled: disabled || busy, busy }}
      onPress={() => onChange(!online)}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.pill,
        online ? styles.on : styles.off,
        (disabled || pressed) && { opacity: disabled ? 0.45 : 0.85 },
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={online ? color.graphite : color.white} />
      ) : (
        <View style={[styles.dot, { backgroundColor: online ? color.graphite : color.onGraphiteMuted }]} />
      )}
      <Text style={[styles.text, { color: online ? color.graphite : color.white }]}>
        {online ? "Online" : "Offline"}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH,
    paddingHorizontal: space.lg,
    borderRadius: radius.sm,
  },
  on: {
    backgroundColor: color.coral,
    boxShadow: depth.buttonAccent,
    backgroundImage: sheen.coral,
  },
  off: {
    backgroundColor: color.graphiteRaised,
    borderWidth: 1,
    borderColor: color.graphiteBorder,
    boxShadow: depth.tile,
    backgroundImage: sheen.dark,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  text: {
    ...type.label,
    fontFamily: font.extrabold,
  },
});
