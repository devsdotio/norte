import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { flatSurface, useFlat } from "./flat";
import { Icon, type IconName } from "./Icon";
import { usePressDepth } from "./motion";
import { color, depth, sheen, font, radius, space, type } from "./theme";

type Variant = "primary" | "accent" | "blue" | "danger" | "outline" | "quiet";

type KitButtonProps = {
  label: string;
  onPress: () => void;
  /**
   * primary = bevelled graphite (the inspo's "Order"), accent = coral with
   * graphite text and a warm glow, blue = Electric Blue with white text (choosing
   * one of several options, e.g. a rider), danger = red with white text (a removal
   * the user has already chosen to make), outline = white with border, quiet = text only.
   */
  variant?: Variant;
  icon?: IconName;
  /** Extra text on the right, e.g. a total. */
  trailing?: string;
  loading?: boolean;
  disabled?: boolean;
  /** Fills its row when inside a horizontal group. */
  flex?: boolean;
};

const FG: Record<Variant, string> = {
  primary: color.white,
  accent: color.graphite,
  blue: color.white,
  danger: color.white,
  outline: color.text,
  quiet: color.text,
};

export function KitButton({
  label,
  onPress,
  variant = "primary",
  icon,
  trailing,
  loading,
  disabled,
  flex,
}: KitButtonProps) {
  const inactive = !!(disabled || loading);
  const flat = useFlat();
  const press = usePressDepth({ maxTilt: flat ? 0 : 2, sink: 0.965 });

  return (
    <Animated.View style={[flex && { flex: 1 }, !inactive && press.style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={trailing ? `${label}, ${trailing}` : label}
        accessibilityState={{ disabled: inactive, busy: !!loading }}
        onPress={onPress}
        onPressIn={(e) => !inactive && press.onPressIn(e)}
        onPressOut={press.onPressOut}
        onLayout={press.onLayout}
        disabled={inactive}
        style={[styles.base, styles[variant], inactive && styles.inactive, flat && flatSurface]}
      >
        {loading ? (
          <ActivityIndicator color={FG[variant]} />
        ) : (
          <View style={styles.content}>
            {icon ? <Icon name={icon} size={18} color={FG[variant]} /> : null}
            <Text style={[styles.label, { color: FG[variant] }]} numberOfLines={1}>
              {label}
            </Text>
            {trailing ? (
              <Text style={[styles.trailing, { color: FG[variant] }]}>{trailing}</Text>
            ) : null}
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 54,
    borderRadius: radius.md,
    paddingHorizontal: space.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  primary: {
    backgroundColor: color.graphite,
    boxShadow: depth.buttonPrimary,
    backgroundImage: sheen.dark,
  },
  accent: {
    backgroundColor: color.coral,
    boxShadow: depth.buttonAccent,
    backgroundImage: sheen.coral,
  },
  blue: {
    backgroundColor: color.blue,
    boxShadow: depth.buttonBlue,
    backgroundImage: sheen.blue,
  },
  danger: {
    backgroundColor: color.danger,
    boxShadow: depth.buttonDanger,
    backgroundImage: sheen.danger,
  },
  outline: {
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.border,
    boxShadow: depth.buttonOutline,
    backgroundImage: sheen.light,
  },
  quiet: {
    backgroundColor: "transparent",
    minHeight: 44,
  },
  inactive: {
    opacity: 0.4,
    boxShadow: depth.none,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  label: {
    ...type.label,
    fontSize: 16,
    fontFamily: font.bold,
  },
  // The amount on a button ("~₱400"): full colour so it reads as part of the
  // action, one step lighter than the label so the label still leads.
  trailing: {
    ...type.label,
    fontSize: 16,
    fontFamily: font.semibold,
  },
});
