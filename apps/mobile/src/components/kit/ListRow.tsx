import type React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { TOUCH, color, radius, space, type, depth, sheen } from "./theme";

type ListRowProps = {
  icon?: IconName;
  /** Coral icon tile instead of a plain icon. */
  iconTone?: "plain" | "coral";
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
  iconTone = "plain",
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
      {icon ? (
        <View style={[styles.iconWrap, iconTone === "coral" && styles.iconCoral]}>
          <Icon name={icon} size={20} color={danger ? color.danger : color.text} />
        </View>
      ) : null}
      <View style={styles.textCol}>
        <Text style={[styles.label, danger && { color: color.danger }]} numberOfLines={2}>
          {label}
        </Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
        {below ? <View style={styles.below}>{below}</View> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-forward" size={18} color={color.textSubtle} /> : null)}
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
  iconWrap: {
    width: 28,
    alignItems: "center",
  },
  iconCoral: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    justifyContent: "center",
    backgroundColor: color.coralSoft,
    boxShadow: depth.chip,
    backgroundImage: sheen.light,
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
