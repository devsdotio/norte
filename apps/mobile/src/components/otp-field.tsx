import { brandColors, graphiteColors } from "@norte/shared";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Animated, Pressable, StyleSheet, TextInput, View } from "react-native";

import { useReducedMotion } from "./kit/motion";
import { font } from "./kit/theme";

type OtpFieldProps = {
  value: string;
  onChangeText: (value: string) => void;
  length?: number;
  autoFocus?: boolean;
  /** The last code was wrong: cells turn red and the row shakes once. */
  error?: boolean;
};

/**
 * One-time code input shown as separate digit cells. A single hidden
 * TextInput holds the value, so paste and SMS autofill still work.
 */
export function OtpField({ value, onChangeText, length = 6, autoFocus, error }: OtpFieldProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);
  const activeIndex = Math.min(value.length, length - 1);
  const reduce = useReducedMotion();
  const shake = useRef(new Animated.Value(0)).current;

  // The iOS "wrong passcode" shake: one short side-to-side, answering the failed attempt.
  useEffect(() => {
    if (!error || reduce) return;
    const step = (toValue: number) =>
      Animated.timing(shake, { toValue, duration: 50, useNativeDriver: true });
    Animated.sequence([step(-10), step(10), step(-7), step(7), step(-3), step(0)]).start();
  }, [error, reduce, shake]);

  return (
    <Pressable
      onPress={() => inputRef.current?.focus()}
      accessibilityLabel={`Verification code, ${length} digits`}
      style={styles.root}
    >
      <Animated.View
        style={[styles.cells, { transform: [{ translateX: shake }] }]}
        pointerEvents="none"
      >
        {Array.from({ length }, (_, i) => (
          <Cell
            key={i}
            char={value[i] ?? ""}
            active={focused && i === activeIndex}
            error={!!error}
            reduce={reduce}
          />
        ))}
      </Animated.View>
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

/** One digit; the digit pops in as it is typed. */
function Cell({
  char,
  active,
  error,
  reduce,
}: {
  char: string;
  active: boolean;
  error: boolean;
  reduce: boolean;
}) {
  const pop = useRef(new Animated.Value(char ? 1 : 0)).current;
  useEffect(() => {
    if (!char || reduce) {
      pop.setValue(char ? 1 : 0);
      return;
    }
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 9 }).start();
  }, [char, reduce, pop]);

  return (
    <View
      style={[
        styles.cell,
        char ? styles.cellFilled : null,
        active ? styles.cellActive : null,
        error ? styles.cellError : null,
      ]}
    >
      <Animated.Text
        maxFontSizeMultiplier={1.3}
        style={[
          styles.cellText,
          {
            opacity: pop,
            transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
          },
        ]}
      >
        {char}
      </Animated.Text>
      {active && !char ? <View style={styles.caret} /> : null}
    </View>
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
  cellError: {
    borderColor: graphiteColors.danger,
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
