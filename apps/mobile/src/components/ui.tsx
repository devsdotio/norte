import { brandColors } from "@norte/shared";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewProps,
} from "react-native";
import type React from "react";

type ScreenProps = ViewProps & {
  /** Screens that own a list pass `scroll={false}`. */
  scroll?: boolean;
};

export function Screen({ children, style, scroll = true, ...rest }: ScreenProps) {
  if (!scroll) {
    return (
      <View style={[styles.screen, styles.screenPadding, style]} {...rest}>
        {children}
      </View>
    );
  }
  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={[styles.screenPadding, style]}
        keyboardShouldPersistTaps="handled"
        {...rest}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Title({ children }: { children: string }) {
  return <Text style={styles.title}>{children}</Text>;
}

export function Subtitle({ children }: { children: React.ReactNode }) {
  return <Text style={styles.subtitle}>{children}</Text>;
}

type FieldProps = TextInputProps & {
  label?: string;
  error?: string;
};

export function Field({ label, error, ...props }: FieldProps) {
  return (
    <View>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        placeholderTextColor="#94A3B8"
        style={[styles.input, error ? styles.inputError : null]}
        autoCapitalize="none"
        accessibilityLabel={label}
        {...props}
      />
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

type ChoiceProps<T extends string> = {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  error?: string;
};

/** Single choice from a short list, as wrapping chips. */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  error,
}: ChoiceProps<T>) {
  return (
    <View style={styles.choice} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chips}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={[styles.chip, selected && styles.chipOn]}
            >
              <Text style={[styles.chipText, selected && styles.chipTextOn]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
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

export function Button({
  label,
  onPress,
  disabled,
  loading,
  variant = "primary",
}: ButtonProps) {
  const isPrimary = variant === "primary";
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        isPrimary ? styles.buttonPrimary : styles.buttonGhost,
        (disabled || loading) && styles.buttonDisabled,
        pressed && !disabled && styles.buttonPressed,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isPrimary ? brandColors.midnightInk : brandColors.voltLime} />
      ) : (
        <Text style={[styles.buttonLabel, !isPrimary && styles.buttonLabelGhost]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function ErrorText({ children }: { children: string }) {
  return <Text style={styles.error}>{children}</Text>;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: brandColors.midnightInk,
  },
  screenPadding: {
    paddingHorizontal: 24,
    paddingTop: 56,
    paddingBottom: 32,
  },
  label: { color: "#CBD5E1", fontSize: 14, marginBottom: 6 },
  inputError: { borderColor: "#FCA5A5" },
  fieldError: { color: "#FCA5A5", fontSize: 13, marginTop: -6, marginBottom: 12 },
  choice: { marginBottom: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  chip: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#475569",
  },
  chipOn: { backgroundColor: brandColors.voltLime, borderColor: brandColors.voltLime },
  chipText: { color: "#E2E8F0", fontSize: 14 },
  chipTextOn: { color: brandColors.midnightInk, fontWeight: "600" },
  title: {
    fontSize: 28,
    fontWeight: "700",
    color: brandColors.white,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    lineHeight: 22,
    color: "#CBD5E1",
    marginBottom: 24,
  },
  input: {
    backgroundColor: "#1E293B",
    borderWidth: 1,
    borderColor: "#334155",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 17,
    color: brandColors.white,
    marginBottom: 12,
  },
  button: {
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: "center",
    marginTop: 8,
  },
  buttonPrimary: {
    // Blueprint §8.3: primary buttons are Volt Lime with Midnight Ink text.
    backgroundColor: brandColors.voltLime,
  },
  buttonGhost: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: "#475569",
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  buttonLabel: {
    color: brandColors.midnightInk,
    fontSize: 17,
    fontWeight: "600",
  },
  buttonLabelGhost: {
    color: "#E2E8F0",
  },
  error: {
    color: "#FCA5A5",
    marginTop: 4,
    marginBottom: 8,
  },
});