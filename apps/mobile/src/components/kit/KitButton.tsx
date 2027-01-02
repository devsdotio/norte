import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { Crossfade, DURATION, useGlide, usePressDepth } from "./motion";
import { color, font, radius, space, type } from "./theme";

type Variant = "primary" | "accent" | "blue" | "danger" | "outline" | "quiet";

type KitButtonProps = {
  label: string;
  onPress: () => void;
  /**
   * primary = graphite (the inspo's "Order"), accent = coral with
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
  const press = usePressDepth({ sink: 0.965 });
  // The label fades to the spinner but keeps its place, so the button never changes width while it works.
  const working = useGlide(loading ? 1 : 0, DURATION.fast);
  // New words fade in place. Digits don't count: a countdown or a price must not blink on every tick.
  const words = `${icon ?? ""}|${label}|${trailing ?? ""}`.replace(/\d/g, "");

  return (
    <Animated.View style={[flex && { flex: 1 }, !inactive && press.style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={trailing ? `${label}, ${trailing}` : label}
        accessibilityState={{ disabled: inactive, busy: !!loading }}
        onPress={onPress}
        onPressIn={() => !inactive && press.onPressIn()}
        onPressOut={press.onPressOut}
        disabled={inactive}
        style={[styles.base, styles[variant], inactive && styles.inactive]}
      >
        <Animated.View style={[styles.words, { opacity: working.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
          <Crossfade id={words}>
            <View style={styles.content}>
              {icon ? <Icon name={icon} size={18} color={FG[variant]} /> : null}
              <Text style={[styles.label, { color: FG[variant] }]} numberOfLines={1}>
                {label}
              </Text>
              {trailing ? (
                <Text style={[styles.trailing, { color: FG[variant] }]}>{trailing}</Text>
              ) : null}
            </View>
          </Crossfade>
        </Animated.View>
        {loading ? (
          <Animated.View style={[StyleSheet.absoluteFill, styles.spinner, { opacity: working }]}>
            <ActivityIndicator color={FG[variant]} />
          </Animated.View>
        ) : null}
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
  },
  accent: {
    backgroundColor: color.coral,
  },
  blue: {
    backgroundColor: color.blue,
  },
  danger: {
    backgroundColor: color.danger,
  },
  outline: {
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.border,
  },
  quiet: {
    backgroundColor: "transparent",
    minHeight: 44,
  },
  inactive: {
    opacity: 0.4,
  },
  words: {
    alignSelf: "stretch",
  },
  spinner: {
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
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
