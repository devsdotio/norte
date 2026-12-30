import {
  PHASE1_BOGO,
  brandColors,
  graphiteColors,
  lightColors,
} from "@norte/shared";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { focusInput } from "@/components/focus-input";
import { useReducedMotion } from "@/components/kit/motion";
import { font } from "@/components/kit/theme";

type PinPadProps = {
  onComplete(pin: string): void;
  error?: string | null;
  disabled?: boolean;
  accessibilityLabel: string;
  /** Dark on the lock screen and sign-in steps; light inside Account sheets. */
  tone?: "dark" | "light";
};

const LENGTH = PHASE1_BOGO.appLock.pinLength;

/**
 * PIN entry (F1.12): one hidden number-pad TextInput under drawn dots, like the sign-in code field.
 * Submits on the last digit, then clears; a new error shakes the dots and clears too.
 */
export function PinPad({
  onComplete,
  error,
  disabled,
  accessibilityLabel,
  tone = "dark",
}: PinPadProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [value, setValue] = useState("");
  const reduce = useReducedMotion();
  const [shake] = useState(() => new Animated.Value(0));
  const dark = tone === "dark";

  useEffect(() => {
    // The PIN was already cleared on submit.
    if (!error || reduce) return;
    const step = (toValue: number) =>
      Animated.timing(shake, { toValue, duration: 50, useNativeDriver: true });
    Animated.sequence([
      step(-10),
      step(10),
      step(-7),
      step(7),
      step(-3),
      step(0),
    ]).start();
  }, [error, reduce, shake]);

  function onChange(text: string) {
    // Ignore typing while busy instead of toggling `editable`, which drops focus and the keyboard on Android.
    if (disabled) return;
    const digits = text.replace(/\D/g, "").slice(0, LENGTH);
    setValue(digits);
    if (digits.length === LENGTH) {
      setValue("");
      onComplete(digits);
    }
  }

  return (
    <Pressable
      onPress={() => focusInput(inputRef.current)}
      accessibilityLabel={accessibilityLabel}
      style={styles.root}
    >
      <Animated.View
        style={[styles.dots, { transform: [{ translateX: shake }] }]}
        pointerEvents="none"
      >
        {Array.from({ length: LENGTH }, (_, i) => (
          <View
            key={i}
            style={[
              styles.dot,
              {
                borderColor: dark
                  ? graphiteColors.textMuted
                  : lightColors.textSubtle,
              },
              i < value.length && {
                backgroundColor: dark
                  ? brandColors.white
                  : brandColors.graphiteNavy,
                borderColor: "transparent",
              },
              error
                ? {
                    borderColor: dark
                      ? graphiteColors.danger
                      : lightColors.danger,
                  }
                : null,
            ]}
          />
        ))}
      </Animated.View>
      {error ? (
        <Text
          style={[
            styles.error,
            { color: dark ? graphiteColors.danger : lightColors.danger },
          ]}
          accessibilityLiveRegion="polite"
        >
          {error}
        </Text>
      ) : null}
      <TextInput
        ref={inputRef}
        testID="pin-input"
        value={value}
        onChangeText={onChange}
        keyboardType="number-pad"
        maxLength={LENGTH}
        secureTextEntry
        autoFocus
        caretHidden
        autoComplete="off"
        importantForAutofill="no"
        style={styles.hiddenInput}
        accessibilityLabel={accessibilityLabel}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: "center", paddingVertical: 12 },
  dots: { flexDirection: "row", gap: 18 },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2 },
  error: {
    marginTop: 14,
    fontSize: 14,
    fontFamily: font.medium,
    textAlign: "center",
  },
  hiddenInput: { position: "absolute", width: 1, height: 1, opacity: 0 },
});
