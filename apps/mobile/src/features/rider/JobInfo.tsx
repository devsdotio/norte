import { StyleSheet, Text, View } from "react-native";

import { Icon, color, space, type, type IconName } from "@/components/kit";

/** One icon + text line inside a job card (drop-off, store, budget). */
export function JobInfo({ icon, children }: { icon: IconName; children: string }) {
  return (
    <View style={styles.row}>
      <Icon name={icon} size={16} color={color.textMuted} />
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
  text: {
    ...type.caption,
    fontSize: 14,
    color: color.textMuted,
    flex: 1,
  },
});
