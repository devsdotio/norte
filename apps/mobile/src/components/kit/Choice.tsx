import type React from "react";
import { useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { SPRING, useReducedMotion, usePressDepth } from "./motion";
import { TOUCH, color, font, radius, space, type } from "./theme";

/** 0 → 1 spring that follows `on`; used for the pop-in. */
function useSelectSpring(on: boolean) {
  const reduce = useReducedMotion();
  const value = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) {
      value.setValue(on ? 1 : 0);
      return;
    }
    Animated.spring(value, { toValue: on ? 1 : 0, useNativeDriver: true, ...SPRING.select }).start();
  }, [on, reduce, value]);
  return value;
}

/* ---------- OptionCard ---------- */

type OptionCardProps = {
  icon: IconName;
  title: string;
  detail?: string;
  /** Value on the right, e.g. a cap. */
  meta?: string;
  /** Shorter row, for a list inside a dialog. */
  compact?: boolean;
  selected: boolean;
  onPress: () => void;
};

/** One choice in a single-select list (radio). Selected = graphite border + filled dot. */
export function OptionCard({ icon, title, detail, meta, compact = false, selected, onPress }: OptionCardProps) {
  const press = usePressDepth({ sink: 0.98 });
  const lift = useSelectSpring(selected);

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={[title, detail, meta].filter(Boolean).join(", ")}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
    >
      <Animated.View
        style={[
          styles.option,
          compact && styles.optionCompact,
          selected && styles.optionOn,
          compact && selected && styles.optionCompactOn,
          press.style,
        ]}
      >
        <View style={[styles.optionIcon, compact && styles.optionIconCompact, selected && styles.optionIconOn]}>
          <Icon name={icon} size={22} color={color.graphite} />
        </View>
        <View style={styles.optionText}>
          <Text style={styles.optionTitle}>{title}</Text>
          {detail ? <Text style={styles.optionDetail}>{detail}</Text> : null}
          {meta ? <Text style={styles.optionMeta}>{meta}</Text> : null}
        </View>
        <View style={[styles.radio, selected && styles.radioOn]}>
          <Animated.View style={[styles.radioDot, { opacity: lift, transform: [{ scale: lift }] }]} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

/* ---------- Checkbox ---------- */

type CheckboxProps = {
  checked: boolean;
  onChange: (next: boolean) => void;
  children: React.ReactNode;
};

/** Tick box with a text label; the whole row is the target. */
/** The text a screen reader reads for the box: the string parts of its children. */
function textOf(children: CheckboxProps["children"]): string | undefined {
  const parts = (Array.isArray(children) ? children : [children]).filter(
    (part): part is string | number => typeof part === "string" || typeof part === "number",
  );
  return parts.length > 0 ? parts.join("").replace(/\s+/g, " ").trim() : undefined;
}

export function Checkbox({ checked, onChange, children }: CheckboxProps) {
  const pop = useSelectSpring(checked);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={textOf(children)}
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      style={styles.check}
    >
      <View style={[styles.box, checked && styles.boxOn]}>
        {checked ? (
          <Animated.View style={{ transform: [{ scale: pop }] }}>
            <Icon name="checkmark" size={16} color={color.white} />
          </Animated.View>
        ) : null}
      </View>
      <Text style={styles.checkText}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg + 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.card,
  },
  // The border grows by what the padding gives up, so the text stays put.
  optionOn: {
    padding: space.lg,
    borderWidth: 2,
    borderColor: color.blue,
    backgroundColor: color.lavenderSoft,
  },
  optionCompact: {
    paddingVertical: space.sm + 1,
    paddingHorizontal: space.md + 1,
  },
  optionCompactOn: {
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
  },
  optionIconCompact: {
    width: 36,
    height: 36,
  },
  optionIconOn: {
    backgroundColor: color.coral,
  },
  optionIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coralSoft,
  },
  optionText: {
    flex: 1,
    minWidth: 0,
  },
  optionTitle: {
    ...type.label,
    color: color.text,
  },
  optionDetail: {
    ...type.caption,
    color: color.textMuted,
    marginTop: 2,
  },
  optionMeta: {
    ...type.caption,
    fontFamily: font.bold,
    color: color.text,
    marginTop: space.xs,
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: color.border,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: {
    borderColor: color.blue,
  },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: color.blue,
  },
  check: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.md,
    minHeight: TOUCH,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: color.textSubtle,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  boxOn: {
    backgroundColor: color.blue,
    borderColor: color.blue,
  },
  checkText: {
    ...type.caption,
    color: color.textMuted,
    flex: 1,
  },
});
