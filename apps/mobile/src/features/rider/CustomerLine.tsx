import { trackRecordLabel } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import { Icon, color, font, space, type } from "@/components/kit";
import type { ErrandCustomer } from "@/lib/errands";

/** F1.2 — who the rider delivers to: name, track record, and any no-shows in warning text. */
export function CustomerLine({ customer }: { customer: ErrandCustomer | null | undefined }) {
  if (!customer) return null;
  const label = trackRecordLabel(customer.record);
  return (
    <View style={styles.row}>
      <Icon name="person-outline" size={16} color={color.textMuted} />
      <Text style={styles.text} numberOfLines={2}>
        <Text style={styles.name}>{customer.displayName}</Text>
        {` · ${label.text}`}
        {label.warning ? <Text style={styles.warning}>{` ${label.warning}`}</Text> : null}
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
  name: {
    fontFamily: font.semibold,
    color: color.text,
  },
  warning: {
    fontFamily: font.semibold,
    color: color.warning,
  },
});
