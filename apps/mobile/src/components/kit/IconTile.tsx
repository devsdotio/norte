import { StyleSheet, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { color, radius } from "./theme";

const TONE = {
  blue: { backgroundColor: color.infoSoft, icon: color.infoInk },
  coral: { backgroundColor: color.coralSoft, icon: color.text },
  success: { backgroundColor: color.successSoft, icon: color.success },
  danger: { backgroundColor: color.dangerSoft, icon: color.danger },
  muted: { backgroundColor: color.muted, icon: color.textMuted },
  /** On a tinted box, where the soft tones vanish. */
  white: { backgroundColor: color.white, icon: color.blue },
} as const;

/** An icon on a soft tinted square: what a row or card is about, found before its text is read. */
export function IconTile({ icon, tone = "blue" }: { icon: IconName; tone?: keyof typeof TONE }) {
  return (
    <View style={[styles.tile, { backgroundColor: TONE[tone].backgroundColor }]}>
      <Icon name={icon} size={20} color={TONE[tone].icon} />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { width: 40, height: 40, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
});
