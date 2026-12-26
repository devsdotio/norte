import { useState } from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";

import { flatSurface, useFlat } from "./flat";
import { Icon, type IconName } from "./Icon";
import { color, font, radius, space, type, depth } from "./theme";

type TextFieldProps = TextInputProps & {
  label?: string;
  icon?: IconName;
  /** Text before the value, e.g. "₱". */
  prefix?: string;
  /** "dark" = for use inside the graphite header (the inspo's search bar). */
  tone?: "light" | "dark";
  hint?: string;
  /** Validation message; replaces the hint and turns the border red. */
  error?: string;
};

export function TextField({
  label,
  icon,
  prefix,
  tone = "light",
  hint,
  error,
  multiline,
  onFocus,
  onBlur,
  style,
  ...props
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const dark = tone === "dark";
  const flat = useFlat();

  return (
    <View>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View
        style={[
          styles.box,
          dark ? styles.boxDark : styles.boxLight,
          multiline && styles.boxMultiline,
          flat && flatSurface,
          flat && !dark && styles.boxFlat,
          focused && styles.boxFocused,
          error ? styles.boxError : null,
        ]}
      >
        {icon ? (
          <Icon name={icon} size={18} color={dark ? color.onGraphiteMuted : color.textMuted} />
        ) : null}
        {prefix ? <Text style={[styles.prefix, dark && { color: color.white }]}>{prefix}</Text> : null}
        <TextInput
          placeholderTextColor={dark ? color.onGraphiteMuted : color.textSubtle}
          selectionColor={color.coral}
          accessibilityLabel={label ?? props.placeholder}
          multiline={multiline}
          textAlignVertical={multiline ? "top" : "center"}
          {...props}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[styles.input, dark && { color: color.white }, multiline && styles.inputMultiline, style]}
        />
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    ...type.caption,
    fontFamily: font.semibold,
    color: color.textMuted,
    marginBottom: space.sm,
  },
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: 52,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  boxLight: {
    backgroundColor: color.card,
    borderColor: color.border,
    boxShadow: depth.well,
  },
  boxDark: {
    backgroundColor: color.graphiteRaised,
    borderColor: color.graphiteRaised,
    boxShadow: depth.wellDark,
  },
  // Without the well's shading the edge alone shows the field: about 3:1 on white.
  boxFlat: {
    borderColor: color.textSubtle,
  },
  boxMultiline: {
    alignItems: "flex-start",
    paddingTop: space.md,
  },
  boxFocused: {
    borderColor: color.coral,
  },
  prefix: {
    ...type.body,
    fontFamily: font.bold,
    color: color.text,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontFamily: font.regular,
    fontSize: 16,
    color: color.text,
    paddingVertical: space.md,
  },
  inputMultiline: {
    minHeight: 72,
    paddingTop: 0,
  },
  boxError: {
    borderColor: color.danger,
  },
  error: {
    ...type.caption,
    color: color.danger,
    marginTop: space.xs,
  },
  hint: {
    ...type.caption,
    color: color.textMuted,
    marginTop: space.xs,
  },
});
