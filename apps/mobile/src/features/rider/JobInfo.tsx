import { StyleSheet, Text, View } from "react-native";

import { Icon, color, space, type, type IconName } from "@/components/kit";

/** One icon + text line inside a job card (drop-off, store, budget). */
export function JobInfo({ icon, children }: { icon: IconName; children: string }) {
  return (
    <View style={styles.row}>
      <Icon name={icon} size={18} color={color.textMuted} />
      <Text style={styles.text} numberOfLines={2}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.sm,
  },
  // Body size in text colour: these lines carry the drop-off, budget and cash, read in the sun.
  text: {
    ...type.body,
    color: color.text,
    flex: 1,
  },
});
