import { trackRecordLabel } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import { Icon, color, font, space, type } from "@/components/kit";
import type { ErrandCustomer } from "@/lib/errands";

/**
 * F1.2 — who the rider delivers to: name, track record, and any no-shows in warning text.
 * F9.5 — "Your suki" when this customer saved the rider as suki.
 */
export function CustomerLine({ customer }: { customer: ErrandCustomer | null | undefined }) {
  if (!customer) return null;
  const label = trackRecordLabel(customer.record);
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.row}>
        <Icon name="person-outline" size={18} color={color.textMuted} />
        <Text style={styles.text} numberOfLines={2}>
          <Text style={styles.name}>{customer.displayName}</Text>
          {` · ${label.text}`}
          {label.warning ? <Text style={styles.warning}>{` ${label.warning}`}</Text> : null}
        </Text>
      </View>
      {customer.isSuki ? (
        <View style={styles.suki} accessible accessibilityLabel="Your suki customer. They saved you to book you directly.">
          <Icon name="heart" size={13} color={color.coral} />
          <Text style={styles.sukiText} numberOfLines={1}>
            Your suki customer
          </Text>
        </View>
      ) : null}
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
    ...type.body,
    color: color.textMuted,
    flex: 1,
  },
  name: {
    fontFamily: font.semibold,
    color: color.text,
  },
  suki: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: color.coralSoft,
  },
  sukiText: {
    ...type.caption,
    fontFamily: font.semibold,
    color: color.text,
  },
  warning: {
    fontFamily: font.semibold,
    color: color.warning,
  },
});
