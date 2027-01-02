import { Animated, Pressable, StyleSheet, Text } from "react-native";

import { Icon, type IconName } from "./Icon";
import { usePop, usePressDepth } from "./motion";
import { TOUCH, color, radius, space, type } from "./theme";

type ChipProps = {
  label: string;
  icon?: IconName;
  /** Colour of the icon when not selected. */
  iconColor?: string;
  selected?: boolean;
  onPress?: () => void;
  /** "checkbox" when several chips can be on at once (tags); "radio" (default) for one of a set. */
  role?: "radio" | "checkbox";
};

/** Pill with an icon ("🥬 Vegan"). Selected = Electric Blue. */
export function Chip({ label, icon, iconColor, selected, onPress, role = "radio" }: ChipProps) {
  const press = usePressDepth({ sink: 0.95 });
  const pop = usePop(!!selected);

  return (
    <Pressable
      accessibilityRole={onPress ? role : "text"}
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected, checked: !!selected }}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      disabled={!onPress}
    >
      <Animated.View style={[styles.chip, selected && styles.selected, press.style]}>
        {icon ? (
          <Animated.View style={pop}>
            <Icon name={icon} size={18} color={selected ? color.white : (iconColor ?? color.coral)} />
          </Animated.View>
        ) : null}
        <Text style={[styles.label, selected && styles.labelSelected]}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH,
    paddingHorizontal: space.lg,
    borderRadius: radius.sm,
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.border,
  },
  selected: {
    backgroundColor: color.blue,
    borderColor: color.blue,
  },
  label: {
    ...type.label,
    color: color.text,
  },
  labelSelected: {
    color: color.white,
  },
});
