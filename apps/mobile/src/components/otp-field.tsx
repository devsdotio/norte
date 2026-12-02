import { brandColors, graphiteColors } from "@norte/shared";
import { useRef, useState, type ComponentRef } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { font } from "./kit/theme";

type OtpFieldProps = {
  value: string;
  onChangeText: (value: string) => void;
  length?: number;
  autoFocus?: boolean;
};

/**
 * One-time code input shown as separate digit cells. A single hidden
 * TextInput holds the value, so paste and SMS autofill still work.
 */
export function OtpField({ value, onChangeText, length = 6, autoFocus }: OtpFieldProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const activeIndex = Math.min(value.length, length - 1);

  return (
    <Pressable
      onPress={() => inputRef.current?.focus()}
      accessibilityLabel={`Verification code, ${length} digits`}
      style={styles.root}
    >
      <View style={styles.cells} pointerEvents="none">
        {Array.from({ length }, (_, i) => {
          const char = value[i] ?? "";
          const isActive = focused && i === activeIndex;
          return (
            <View
              key={i}
              style={[styles.cell, char ? styles.cellFilled : null, isActive ? styles.cellActive : null]}
            >
              <Text style={styles.cellText}>{char}</Text>
              {isActive && !char ? <View style={styles.caret} /> : null}
            </View>
          );
        })}
      </View>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={(text) => onChangeText(text.replace(/\D/g, "").slice(0, length))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        maxLength={length}
        autoFocus={autoFocus}
        caretHidden
        style={styles.hiddenInput}
        accessibilityLabel="Verification code"
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    marginBottom: 12,
  },
  cells: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  cell: {
    flex: 1,
    aspectRatio: 0.82,
    maxHeight: 64,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: graphiteColors.border,
    backgroundColor: graphiteColors.raised,
    alignItems: "center",
    justifyContent: "center",
  },
  cellFilled: {
    borderColor: graphiteColors.textMuted,
  },
  cellActive: {
    borderColor: brandColors.sunsetCoral,
    shadowColor: brandColors.sunsetCoral,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
  },
  cellText: {
    fontSize: 24,
    fontFamily: font.bold,
    color: brandColors.white,
  },
  caret: {
    position: "absolute",
    width: 2,
    height: 24,
    borderRadius: 1,
    backgroundColor: brandColors.sunsetCoral,
  },
  hiddenInput: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0,
  },
});
