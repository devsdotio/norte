import { brandColors, graphiteColors } from "@norte/shared";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";

import { Icon, type IconName } from "./kit/Icon";
import { FadeIn } from "./kit/motion";
import { font } from "./kit/theme";

/*
 * Dark-surface controls for the sign-in screens (Graphite Navy sheet).
 * Customer and rider screens use the light kit in ./kit instead.
 */

type FieldProps = TextInputProps & {
  /** Fixed text shown before the input, e.g. a country code. */
  prefix?: string;
  /** Leading icon; it turns coral while the field is focused. */
  icon?: IconName;
  /** Red border, for a value that can't be right; say why with an ErrorText under it. */
  invalid?: boolean;
};

/** Text input on graphite; the border turns coral while focused. */
export function Field({ prefix, icon, invalid, style, onFocus, onBlur, ...props }: FieldProps) {
  const [focused, setFocused] = useState(false);
  const inRow = !!(prefix || icon);

  const input = (
    <TextInput
      placeholderTextColor={graphiteColors.textMuted}
      autoCapitalize="none"
      selectionColor={brandColors.sunsetCoral}
      {...props}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        onBlur?.(e);
      }}
      style={[
        styles.input,
        inRow ? styles.inputWithPrefix : null,
        icon && !prefix ? styles.inputWithIcon : null,
        !inRow && focused ? styles.focused : null,
        !inRow && invalid ? styles.invalid : null,
        style,
      ]}
    />
  );

  if (!inRow) return input;

  return (
    <View style={[styles.fieldRow, focused ? styles.focused : null, invalid ? styles.invalid : null]}>
      {icon ? (
        <View style={[styles.fieldIcon, props.multiline && styles.fieldIconTop]}>
          <Icon
            name={icon}
            size={20}
            color={focused ? brandColors.sunsetCoral : graphiteColors.textMuted}
          />
        </View>
      ) : null}
      {prefix ? (
        <>
          <View style={styles.prefix}>
            <Text style={styles.prefixText}>{prefix}</Text>
          </View>
          <View style={styles.prefixDivider} />
        </>
      ) : null}
      {input}
    </View>
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: "primary" | "ghost";
  /** Icon after the label, e.g. arrow-forward for "continue". */
  icon?: IconName;
};

/**
 * Pill button. Primary = coral with graphite text; ghost = outline.
 * Disabled reads as a raised graphite slab (faded coral looked broken);
 * loading keeps the coral and shows a spinner.
 */
export function Button({
  label,
  onPress,
  disabled,
  loading,
  variant = "primary",
  icon,
}: ButtonProps) {
  const isPrimary = variant === "primary";
  const inactive = !!(disabled || loading);
  const looksDisabled = !!disabled && !loading;
  const labelColor = looksDisabled
    ? graphiteColors.textMuted
    : isPrimary
      ? brandColors.graphiteNavy
      : brandColors.white;
  const scale = useRef(new Animated.Value(1)).current;

  function pressTo(value: number) {
    Animated.spring(scale, {
      toValue: value,
      useNativeDriver: true,
      speed: 40,
      bounciness: 0,
    }).start();
  }

  return (
    <Animated.View style={[styles.buttonWrap, { transform: [{ scale }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: inactive, busy: !!loading }}
        onPress={onPress}
        onPressIn={() => !inactive && pressTo(0.97)}
        onPressOut={() => pressTo(1)}
        disabled={inactive}
        style={[
          styles.button,
          isPrimary ? styles.buttonPrimary : styles.buttonGhost,
          looksDisabled && styles.buttonDisabled,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={isPrimary ? brandColors.graphiteNavy : brandColors.sunsetCoral} />
        ) : (
          <View style={styles.buttonContent}>
            <Text style={[styles.buttonLabel, !isPrimary && styles.buttonLabelGhost, { color: labelColor }]}>
              {label}
            </Text>
            {icon ? <Icon name={icon} size={20} color={labelColor} /> : null}
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

/** Error under a field; eases in so the change is noticed, keyed by its text. */
export function ErrorText({ children }: { children: string }) {
  return (
    <FadeIn key={children} distance={4}>
      <Text accessibilityRole="alert" style={styles.error}>
        {children}
      </Text>
    </FadeIn>
  );
}

/** Field label on graphite, above an input or a group of chips. */
export function FieldLabel({ children, hint }: { children: string; hint?: string }) {
  return (
    <View style={styles.labelWrap}>
      <Text style={styles.label}>{children}</Text>
      {hint ? <Text style={styles.labelHint}>{hint}</Text> : null}
    </View>
  );
}

type SelectFieldProps = {
  value: string | null;
  placeholder: string;
  accessibilityLabel: string;
  onPress: () => void;
  /** Leading icon; coral once a value is chosen. */
  icon?: IconName;
};

/** Looks like a Field; opens a picker. */
export function SelectField({ value, placeholder, accessibilityLabel, onPress, icon }: SelectFieldProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: value ?? "Not chosen" }}
      onPress={onPress}
      style={({ pressed }) => [styles.input, styles.select, pressed && styles.selectPressed]}
    >
      {icon ? (
        <Icon
          name={icon}
          size={20}
          color={value ? brandColors.sunsetCoral : graphiteColors.textMuted}
        />
      ) : null}
      <Text style={[styles.selectText, !value && styles.selectPlaceholder]} numberOfLines={1}>
        {value ?? placeholder}
      </Text>
      <Icon name="chevron-down" size={20} color={graphiteColors.textMuted} />
    </Pressable>
  );
}

type ChoiceChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: IconName;
};

/** Single-choice pill on graphite; selected = coral with graphite text. */
export function ChoiceChip({ label, selected, onPress, icon }: ChoiceChipProps) {
  const tint = selected ? brandColors.graphiteNavy : graphiteColors.textSubtle;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, checked: selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      {icon ? <Icon name={icon} size={18} color={tint} /> : null}
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fieldIcon: {
    justifyContent: "center",
    paddingLeft: 16,
  },
  fieldIconTop: {
    justifyContent: "flex-start",
    paddingTop: 18,
  },
  inputWithIcon: {
    paddingLeft: 12,
  },
  buttonContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  labelWrap: {
    marginBottom: 8,
  },
  label: {
    fontSize: 15,
    fontFamily: font.semibold,
    color: brandColors.white,
  },
  labelHint: {
    marginTop: 2,
    fontFamily: font.regular,
    fontSize: 14,
    lineHeight: 20,
    color: graphiteColors.textMuted,
  },
  select: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  selectPressed: {
    borderColor: graphiteColors.textMuted,
  },
  selectText: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: 17,
    color: brandColors.white,
  },
  selectPlaceholder: {
    color: graphiteColors.textMuted,
  },
  chip: {
    flexDirection: "row",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: graphiteColors.border,
    backgroundColor: graphiteColors.raised,
    alignItems: "center",
    justifyContent: "center",
  },
  chipSelected: {
    backgroundColor: brandColors.electricBlue,
    borderColor: brandColors.electricBlue,
  },
  chipText: {
    fontSize: 15,
    fontFamily: font.semibold,
    color: brandColors.white,
  },
  chipTextSelected: {
    color: brandColors.white,
  },
  fieldRow: {
    flexDirection: "row",
    alignItems: "stretch",
    marginBottom: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: graphiteColors.border,
    backgroundColor: graphiteColors.raised,
    overflow: "hidden",
  },
  prefix: {
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  prefixDivider: {
    width: 1,
    marginVertical: 12,
    backgroundColor: graphiteColors.border,
  },
  prefixText: {
    fontSize: 17,
    fontFamily: font.semibold,
    color: brandColors.white,
  },
  input: {
    minHeight: 56,
    backgroundColor: graphiteColors.raised,
    borderWidth: 1,
    borderColor: graphiteColors.border,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 16,
    fontFamily: font.regular,
    fontSize: 17,
    color: brandColors.white,
    marginBottom: 12,
  },
  inputWithPrefix: {
    flex: 1,
    marginBottom: 0,
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: "transparent",
    // The row draws the focus ring; drop the browser's own outline (web only).
    outlineWidth: 0,
  },
  focused: {
    borderColor: brandColors.sunsetCoral,
    boxShadow: "0 0 0 3px rgba(255, 122, 89, 0.18)",
  },
  invalid: {
    borderColor: graphiteColors.danger,
  },
  buttonWrap: {
    marginTop: 8,
  },
  button: {
    minHeight: 56,
    borderRadius: 999,
    paddingVertical: 16,
    paddingHorizontal: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonPrimary: {
    backgroundColor: brandColors.sunsetCoral,
  },
  buttonGhost: {
    backgroundColor: graphiteColors.raised,
    borderWidth: 1,
    borderColor: graphiteColors.border,
  },
  buttonDisabled: {
    backgroundColor: graphiteColors.raised,
    borderWidth: 1,
    borderColor: graphiteColors.border,
  },
  buttonLabel: {
    color: brandColors.graphiteNavy,
    fontSize: 17,
    fontFamily: font.bold,
    letterSpacing: 0.2,
  },
  buttonLabelGhost: {
    color: brandColors.white,
    fontFamily: font.semibold,
  },
  error: {
    fontFamily: font.regular,
    color: graphiteColors.danger,
    marginTop: 4,
    marginBottom: 8,
  },
});
