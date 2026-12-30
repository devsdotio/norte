import { useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useRevealField } from "./AppScreen";
import { Icon, type IconName } from "./Icon";
import { DURATION, EASE_IN, useReducedMotion } from "./motion";
import { TOUCH, color, font, radius, space, type } from "./theme";
import { useAppLockStatus } from "@/lib/app-lock-context";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const ROW = 44;
/** Extra sheet below the screen edge, so a spring never shows a gap under it. */
const BLEED = 48;

type DateFieldProps = {
  label: string;
  /** YYYY-MM-DD, or "" when nothing is chosen yet. */
  value: string;
  onChange: (value: string) => void;
  /** Earliest and latest selectable year (inclusive). */
  minYear: number;
  maxYear: number;
  /** Year the picker opens on when nothing is chosen yet. */
  defaultYear?: number;
  placeholder?: string;
  hint?: string;
  error?: string;
  /** Each new value scrolls to this field, e.g. when a form's error is about it. */
  revealOn?: unknown;
  icon?: IconName;
};

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parse(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/** "15 March 1995" — the way a date is read off an ID card. */
export function formatLongDate(value: string): string | null {
  const p = parse(value);
  return p ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : null;
}

/**
 * Date entry by picking, not typing: a field that opens a bottom sheet with
 * Month, Day and Year lists. Only valid dates can be chosen (days follow the
 * month and leap years; years stay within the given range).
 */
export function DateField({
  label,
  value,
  onChange,
  minYear,
  maxYear,
  defaultYear,
  placeholder = "Choose a date",
  hint,
  error,
  revealOn,
  icon = "calendar-outline",
}: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const shown = formatLongDate(value);
  const root = useRef<React.ComponentRef<typeof View>>(null);
  const reveal = useRevealField();
  useEffect(() => {
    if (revealOn && root.current) reveal?.(root.current);
  }, [revealOn, reveal]);

  return (
    <View ref={root}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: shown ?? "Not chosen" }}
        accessibilityHint="Opens a date picker"
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.box, error && styles.boxError, pressed && styles.boxPressed]}
      >
        <Icon name={icon} size={18} color={shown ? color.blue : color.textMuted} />
        <Text style={[styles.value, !shown && styles.placeholder]} numberOfLines={1}>
          {shown ?? placeholder}
        </Text>
        <Icon name="chevron-down" size={18} color={color.textMuted} />
      </Pressable>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}

      {open ? (
        <DateSheet
          title={label}
          value={value}
          minYear={minYear}
          maxYear={maxYear}
          defaultYear={defaultYear ?? maxYear}
          onCancel={() => setOpen(false)}
          onDone={(next) => {
            setOpen(false);
            onChange(next);
          }}
        />
      ) : null}
    </View>
  );
}

function DateSheet({
  title,
  value,
  minYear,
  maxYear,
  defaultYear,
  onCancel,
  onDone,
}: {
  title: string;
  value: string;
  minYear: number;
  maxYear: number;
  defaultYear: number;
  onCancel: () => void;
  onDone: (value: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const start = parse(value);
  const [year, setYear] = useState(
    Math.min(Math.max(start?.y ?? defaultYear, minYear), maxYear),
  );
  const [month, setMonth] = useState(start?.m ?? 1);
  const [day, setDay] = useState(start?.d ?? 1);

  const maxDay = daysIn(year, month);
  const safeDay = Math.min(day, maxDay);

  const months = useMemo(() => MONTHS.map((name, i) => ({ key: i + 1, label: name })), []);
  const days = useMemo(
    () => Array.from({ length: maxDay }, (_, i) => ({ key: i + 1, label: String(i + 1) })),
    [maxDay],
  );
  // Newest first: most people pick a recent year.
  const years = useMemo(
    () =>
      Array.from({ length: maxYear - minYear + 1 }, (_, i) => {
        const y = maxYear - i;
        return { key: y, label: String(y) };
      }),
    [minYear, maxYear],
  );

  // The sheet animates itself (the Modal does not), so the dim backdrop fades
  // while the sheet rises from the bottom edge and stays attached to it.
  const reduced = useReducedMotion();
  const shown = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  useEffect(() => {
    if (reduced) {
      shown.setValue(1);
      return;
    }
    Animated.spring(shown, {
      toValue: 1,
      damping: 26,
      stiffness: 260,
      mass: 1,
      overshootClamping: true,
      useNativeDriver: true,
    }).start();
  }, [reduced, shown]);

  function close(then: () => void) {
    if (closing.current) return;
    closing.current = true;
    if (reduced) {
      then();
      return;
    }
    Animated.timing(shown, {
      toValue: 0,
      duration: DURATION.base,
      easing: EASE_IN,
      useNativeDriver: true,
    }).start(() => then());
  }

  function done() {
    const mm = String(month).padStart(2, "0");
    const dd = String(safeDay).padStart(2, "0");
    const next = `${year}-${mm}-${dd}`;
    close(() => onDone(next));
  }
  const cancel = () => close(onCancel);
  // Native modals sit above the app lock (F1.12): hide them while it shows; they come back on unlock.
  const locked = useAppLockStatus() === "locked";

  const translateY = shown.interpolate({ inputRange: [0, 1], outputRange: [480, 0] });

  return (
    <Modal
      visible={!locked}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={cancel}
    >
      <View style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: shown }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={cancel} accessibilityLabel="Close" />
        </Animated.View>
        <Animated.View
          style={[
            styles.sheet,
            {
              paddingBottom: Math.max(insets.bottom, space.lg) + BLEED,
              marginBottom: -BLEED,
              transform: [{ translateY }],
            },
          ]}
        >
          <View style={styles.grabber} />
          <View style={styles.sheetHeader}>
            <Pressable accessibilityRole="button" onPress={cancel} hitSlop={8} style={styles.headerBtn}>
              <Text style={styles.cancel}>Cancel</Text>
            </Pressable>
            <Text accessibilityRole="header" style={styles.sheetTitle} numberOfLines={1}>
              {title}
            </Text>
            <Pressable accessibilityRole="button" onPress={done} hitSlop={8} style={styles.headerBtn}>
              <Text style={styles.done}>Done</Text>
            </Pressable>
          </View>
          <Text style={styles.preview} accessibilityLiveRegion="polite">
            {`${safeDay} ${MONTHS[month - 1]} ${year}`}
          </Text>
          <View style={styles.columns}>
            <Column label="Month" items={months} selected={month} onSelect={setMonth} flex={1.6} />
            <Column label="Day" items={days} selected={safeDay} onSelect={setDay} flex={0.8} />
            <Column label="Year" items={years} selected={year} onSelect={setYear} flex={1} />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

type Item = { key: number; label: string };

function Column({
  label,
  items,
  selected,
  onSelect,
  flex,
}: {
  label: string;
  items: Item[];
  selected: number;
  onSelect: (key: number) => void;
  flex: number;
}) {
  const index = Math.max(
    0,
    items.findIndex((it) => it.key === selected),
  );
  const listRef = useRef<FlatList<Item>>(null);

  const render = ({ item }: ListRenderItemInfo<Item>) => {
    const on = item.key === selected;
    return (
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ selected: on, checked: on }}
        accessibilityLabel={`${label} ${item.label}`}
        onPress={() => onSelect(item.key)}
        style={[styles.row, on && styles.rowOn]}
      >
        <Text style={[styles.rowText, on && styles.rowTextOn]}>{item.label}</Text>
      </Pressable>
    );
  };

  return (
    <View style={{ flex }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.colLabel}>{label}</Text>
      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={(it) => String(it.key)}
        renderItem={render}
        extraData={selected}
        getItemLayout={(_, i) => ({ length: ROW, offset: ROW * i, index: i })}
        // Open with the current choice near the middle of the list.
        initialScrollIndex={Math.max(0, index - 2)}
        showsVerticalScrollIndicator={false}
        style={styles.list}
      />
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
    borderColor: color.textSubtle,
    backgroundColor: color.card,
  },
  boxPressed: {
    borderColor: color.blue,
  },
  boxError: {
    borderColor: color.danger,
  },
  value: {
    flex: 1,
    fontFamily: font.medium,
    fontSize: 16,
    color: color.text,
  },
  placeholder: {
    fontFamily: font.regular,
    color: color.textSubtle,
  },
  hint: {
    ...type.caption,
    color: color.textMuted,
    marginTop: space.xs,
  },
  error: {
    ...type.caption,
    color: color.danger,
    marginTop: space.xs,
  },
  root: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    backgroundColor: color.scrim,
  },
  sheet: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: color.card,
  },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 5,
    borderRadius: 2.5,
    marginBottom: space.xs,
    backgroundColor: color.border,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerBtn: {
    minWidth: 64,
    minHeight: TOUCH,
    justifyContent: "center",
  },
  cancel: {
    ...type.body,
    color: color.textMuted,
  },
  done: {
    ...type.body,
    fontFamily: font.bold,
    color: color.blue,
    textAlign: "right",
  },
  sheetTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: font.semibold,
    fontSize: 17,
    color: color.text,
  },
  preview: {
    marginTop: space.xs,
    marginBottom: space.md,
    textAlign: "center",
    fontFamily: font.bold,
    fontSize: 20,
    letterSpacing: -0.3,
    color: color.text,
  },
  columns: {
    flexDirection: "row",
    gap: space.sm,
  },
  colLabel: {
    ...type.caption,
    fontFamily: font.semibold,
    color: color.textMuted,
    textAlign: "center",
    marginBottom: space.xs,
  },
  list: {
    height: ROW * 5,
    borderRadius: radius.md,
    backgroundColor: color.lavenderSoft,
  },
  row: {
    height: ROW,
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: 4,
    borderRadius: radius.sm,
  },
  rowOn: {
    backgroundColor: color.blue,
  },
  rowText: {
    fontFamily: font.medium,
    fontSize: 16,
    color: color.text,
  },
  rowTextOn: {
    fontFamily: font.bold,
    color: color.white,
  },
});
