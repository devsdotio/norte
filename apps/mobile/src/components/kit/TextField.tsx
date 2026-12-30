import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";

import { useRevealField } from "./AppScreen";
import { Icon, type IconName } from "./Icon";
import { color, font, radius, space, type } from "./theme";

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
  /** A button beside the box, e.g. "Apply"; the label and message keep the full width. */
  action?: React.ReactNode;
  /** Each new value scrolls to this field and focuses it, e.g. when a form's error is about it. */
  revealOn?: unknown;
};

export function TextField({
  label,
  icon,
  prefix,
  tone = "light",
  hint,
  error,
  action,
  revealOn,
  multiline,
  onFocus,
  onBlur,
  style,
  ...props
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  const dark = tone === "dark";
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const reveal = useRevealField();
  useEffect(() => {
    if (!revealOn || !input.current) return;
    reveal?.(input.current);
    input.current.focus();
  }, [revealOn, reveal]);

  return (
    <View>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.row}>
        <View
          style={[
            styles.box,
            dark ? styles.boxDark : styles.boxLight,
            multiline && styles.boxMultiline,
            focused && styles.boxFocused,
            error ? styles.boxError : null,
          ]}
        >
          {icon ? (
            <Icon name={icon} size={18} color={dark ? color.onGraphiteMuted : color.textMuted} />
          ) : null}
          {prefix ? <Text style={[styles.prefix, dark && { color: color.white }]}>{prefix}</Text> : null}
          <TextInput
            ref={input}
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
        {action}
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
  row: {
    flexDirection: "row",
    gap: space.sm,
  },
  box: {
    flex: 1,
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
    // The edge alone shows the field: about 3:1 on white.
    borderColor: color.textSubtle,
  },
  boxDark: {
    backgroundColor: color.graphiteRaised,
    borderColor: color.graphiteBorder,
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
