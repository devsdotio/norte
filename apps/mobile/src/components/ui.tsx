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

/*
 * Dark-surface controls for the sign-in screens (Graphite Navy sheet).
 * Customer and rider screens use the light kit in ./kit instead.
 */

type FieldProps = TextInputProps & {
  /** Fixed text shown before the input, e.g. a country code. */
  prefix?: string;
};

/** Text input on graphite; the border turns coral while focused. */
export function Field({ prefix, style, onFocus, onBlur, ...props }: FieldProps) {
  const [focused, setFocused] = useState(false);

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
        prefix ? styles.inputWithPrefix : null,
        !prefix && focused ? styles.focused : null,
        style,
      ]}
    />
  );

  if (!prefix) return input;

  return (
    <View style={[styles.fieldRow, focused ? styles.focused : null]}>
      <View style={styles.prefix}>
        <Text style={styles.prefixText}>{prefix}</Text>
      </View>
      <View style={styles.prefixDivider} />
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
};

/** Pill button. Primary = coral with graphite text; ghost = outline. */
export function Button({
  label,
  onPress,
  disabled,
  loading,
  variant = "primary",
}: ButtonProps) {
  const isPrimary = variant === "primary";
  const inactive = !!(disabled || loading);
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
          inactive && styles.buttonDisabled,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={isPrimary ? brandColors.graphiteNavy : brandColors.sunsetCoral} />
        ) : (
          <Text style={[styles.buttonLabel, !isPrimary && styles.buttonLabelGhost]}>{label}</Text>
        )}
      </Pressable>
    </Animated.View>
  );
}

export function ErrorText({ children }: { children: string }) {
  return (
    <Text accessibilityRole="alert" style={styles.error}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  fieldRow: {
    flexDirection: "row",
    alignItems: "stretch",
    marginBottom: 12,
    borderRadius: 16,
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
    fontWeight: "600",
    color: brandColors.white,
  },
  input: {
    minHeight: 56,
    backgroundColor: graphiteColors.raised,
    borderWidth: 1,
    borderColor: graphiteColors.border,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 16,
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
  },
  focused: {
    borderColor: brandColors.sunsetCoral,
    shadowColor: brandColors.sunsetCoral,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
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
    shadowColor: brandColors.sunsetCoral,
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  buttonGhost: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: graphiteColors.border,
  },
  buttonDisabled: {
    opacity: 0.4,
    shadowOpacity: 0,
    elevation: 0,
  },
  buttonLabel: {
    color: brandColors.graphiteNavy,
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  buttonLabelGhost: {
    color: brandColors.white,
    fontWeight: "600",
  },
  error: {
    color: graphiteColors.danger,
    marginTop: 4,
    marginBottom: 8,
  },
});
