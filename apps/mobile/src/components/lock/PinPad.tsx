import { PHASE1_BOGO, graphiteColors } from "@norte/shared";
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
import { SPRING, useReducedMotion } from "@/components/kit/motion";
import { color, font, radius, space } from "@/components/kit/theme";

type PinPadProps = {
  onComplete(pin: string): void;
  error?: string | null;
  disabled?: boolean;
  accessibilityLabel: string;
  /** The surface under it: "dark" on sign-in steps, "light" on white (the lock sheet, Account). */
  tone?: "dark" | "light";
};

const LENGTH = PHASE1_BOGO.appLock.pinLength;

/**
 * PIN entry (F1.12): one hidden number-pad TextInput under drawn boxes, like the sign-in code field: white boxes with a
 * blue dot per digit. Submits on the last digit, then clears; a new error shakes the boxes and clears too.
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
  const [focused, setFocused] = useState(false);
  const reduce = useReducedMotion();
  const [shake] = useState(() => new Animated.Value(0));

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
        style={[styles.cells, { transform: [{ translateX: shake }] }]}
        pointerEvents="none"
      >
        {Array.from({ length: LENGTH }, (_, i) => (
          <PinCell
            key={i}
            filled={i < value.length}
            active={focused && i === value.length}
            error={!!error && value.length === 0}
            light={tone === "light"}
            reduce={reduce}
          />
        ))}
      </Animated.View>
      {error ? (
        <Text
          style={[
            styles.error,
            { color: tone === "light" ? color.danger : graphiteColors.danger },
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
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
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

/** One digit: a dot that pops in, never the digit itself. */
function PinCell({
  filled,
  active,
  error,
  light,
  reduce,
}: {
  filled: boolean;
  active: boolean;
  error: boolean;
  light: boolean;
  reduce: boolean;
}) {
  const [pop] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!filled || reduce) {
      pop.setValue(filled ? 1 : 0);
      return;
    }
    const anim = Animated.spring(pop, { toValue: 1, useNativeDriver: true, ...SPRING.select });
    anim.start();
    return () => anim.stop();
  }, [filled, reduce, pop]);

  return (
    <View
      style={[
        styles.cell,
        light && styles.cellLight,
        active && styles.cellActive,
        error && styles.cellError,
      ]}
    >
      <Animated.View style={[styles.dot, { opacity: pop, transform: [{ scale: pop }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: "center", paddingVertical: 12 },
  cells: { flexDirection: "row", gap: space.md },
  cell: {
    width: 60,
    height: 64,
    borderRadius: radius.md,
    borderWidth: 3,
    borderColor: color.white,
    backgroundColor: color.white,
    alignItems: "center",
    justifyContent: "center",
  },
  // On a white card the boxes need a tint to show.
  cellLight: { backgroundColor: color.infoSoft, borderColor: color.infoSoft },
  cellActive: { borderColor: color.coral },
  cellError: { borderColor: color.danger },
  dot: { width: 18, height: 18, borderRadius: 9, backgroundColor: color.blue },
  error: {
    marginTop: 14,
    fontSize: 14,
    fontFamily: font.medium,
    textAlign: "center",
  },
  hiddenInput: { position: "absolute", width: 1, height: 1, opacity: 0 },
});
