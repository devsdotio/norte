import { StyleSheet, Text, View } from "react-native";

import { Icon, color, space, type, type IconName } from "@/components/kit";

import type { MapPinKind } from "./map-html";
import { PIN_COLORS } from "./pin-colors";

/** A pin named in words next to an icon of its colour, so colour is never the only cue. The rider's pin is a motorbike. */
export function PinKey({ kind, label }: { kind: MapPinKind; label: string }) {
  const icon: IconName = kind === "rider" ? "bicycle" : "location";
  return (
    <View style={styles.key}>
      <Icon name={icon} size={16} color={PIN_COLORS[kind]} />
      <Text style={styles.text}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  key: { flexDirection: "row", alignItems: "center", gap: space.xs },
  text: { ...type.caption, color: color.textMuted },
});
