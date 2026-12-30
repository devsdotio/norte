import type React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { IconTile } from "./IconTile";
import { TOUCH, color, space, type } from "./theme";

type ListRowProps = {
  icon?: IconName;
  /** Colour of the icon tile: coral for a store or an order to start, blue for the rest. */
  iconTone?: "blue" | "coral";
  label: string;
  detail?: string;
  /** Under the detail, e.g. a <StatusPill> too long for the right side. */
  below?: React.ReactNode;
  /** Right side: a value, a switch, a button. A chevron is shown when pressable and empty. */
  right?: React.ReactNode;
  onPress?: () => void;
  /** Draw the hairline under the row (off for the last row). */
  divider?: boolean;
  danger?: boolean;
  disabled?: boolean;
  /** What pressing the row does, when the label doesn't say (e.g. "Edit your name"). */
  accessibilityHint?: string;
  /** Spoken instead of label + detail, when `right` or `below` says something too. */
  accessibilityLabel?: string;
};

/** One line of a list card ("↻ Repeat last order"). */
export function ListRow({
  icon,
  iconTone = "blue",
  label,
  detail,
  below,
  right,
  onPress,
  divider = true,
  danger,
  disabled,
  accessibilityHint,
  accessibilityLabel,
}: ListRowProps) {
  const content = (
    <>
      {icon ? <IconTile icon={icon} tone={danger ? "danger" : iconTone} /> : null}
      <View style={styles.textCol}>
        <Text style={[styles.label, danger && { color: color.danger }]} numberOfLines={2}>
          {label}
        </Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
        {below ? <View style={styles.below}>{below}</View> : null}
      </View>
      {/* In a view of its own, so a pill (which aligns itself to the top) sits in the middle of the row. */}
      {right ? <View>{right}</View> : (onPress ? <Icon name="chevron-forward" size={18} color={color.textSubtle} /> : null)}
    </>
  );

  const rowStyle = [styles.row, divider && styles.divider, disabled && { opacity: 0.5 }];

  if (!onPress) {
    return <View style={rowStyle}>{content}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (detail ? `${label}, ${detail}` : label)}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [...rowStyle, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: TOUCH + space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
  },
  divider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.border,
  },
  pressed: {
    backgroundColor: color.muted,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    ...type.label,
    color: color.text,
  },
  below: {
    marginTop: space.sm,
  },
  detail: {
    ...type.caption,
    color: color.textMuted,
    marginTop: 2,
  },
});
