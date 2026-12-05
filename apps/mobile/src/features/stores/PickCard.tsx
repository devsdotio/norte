import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Card, Icon, TOUCH, color, depth, sheen, font, radius, space, type, usePressDepth } from "@/components/kit";
import { peso } from "@/features/shared/money";

import type { StorePick } from "./data";

type PickCardProps = {
  pick: StorePick;
  qty: number;
  onAdd: () => void;
  onRemove: () => void;
};

/**
 * One suggested item: icon, name, unit, approx price, then a full-width
 * control: "Add" until it is in the list, then a stepper. The price sits on its
 * own line so it never crowds the stepper in a two-column grid.
 */
export function PickCard({ pick, qty, onAdd, onRemove }: PickCardProps) {
  return (
    <Card style={styles.card}>
      <View style={styles.art}>
        <Icon name={pick.icon} size={34} color={color.coral} />
      </View>
      <Text style={styles.name} numberOfLines={2}>
        {pick.name}
      </Text>
      {pick.unit ? <Text style={styles.unit}>{pick.unit}</Text> : null}
      <Text style={styles.price} accessibilityLabel={`About ${peso(pick.approxPhp)}`}>
        {`~${peso(pick.approxPhp)}`}
      </Text>
      <View style={styles.footer}>
        {qty === 0 ? (
          <AddButton label={`Add ${pick.name} to Pabili list`} onPress={onAdd} />
        ) : (
          <View style={styles.stepper}>
            <RoundButton icon="remove" label={`Remove one ${pick.name}`} onPress={onRemove} />
            <Text style={styles.qty} accessibilityLabel={`${qty} in list`}>
              {qty}
            </Text>
            <RoundButton icon="add" label={`Add another ${pick.name}`} onPress={onAdd} accent />
          </View>
        )}
      </View>
    </Card>
  );
}

function AddButton({ label, onPress }: { label: string; onPress: () => void }) {
  const press = usePressDepth({ maxTilt: 0, sink: 0.96 });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      onLayout={press.onLayout}
      hitSlop={6}
    >
      <Animated.View style={[styles.add, press.style]}>
        <Icon name="add" size={18} color={color.graphite} />
        <Text style={styles.addLabel}>Add</Text>
      </Animated.View>
    </Pressable>
  );
}

function RoundButton({
  icon,
  label,
  onPress,
  accent,
}: {
  icon: "add" | "remove";
  label: string;
  onPress: () => void;
  accent?: boolean;
}) {
  const press = usePressDepth({ maxTilt: 0, sink: 0.85 });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      onLayout={press.onLayout}
      hitSlop={6}
    >
      <Animated.View style={[styles.round, accent ? styles.roundAccent : styles.roundPlain, press.style]}>
        <Icon name={icon} size={18} color={accent ? color.graphite : color.text} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: space.md,
    gap: 2,
    minHeight: 196,
  },
  art: {
    height: 84,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coralSoft,
    marginBottom: space.sm,
    boxShadow: depth.chip,
    backgroundImage: sheen.light,
  },
  name: {
    ...type.label,
    color: color.text,
  },
  unit: {
    ...type.caption,
    fontSize: 12,
    color: color.textMuted,
  },
  price: {
    ...type.label,
    fontFamily: font.extrabold,
    color: color.text,
    marginTop: space.xs,
  },
  footer: {
    marginTop: "auto",
    paddingTop: space.sm,
  },
  // Same height as the stepper, so a card keeps its size when an item is added.
  // A soft tint, not solid coral: a grid of solid coral buttons would compete
  // with the screen's one call to action, the Pabili list bar (ADR-024).
  add: {
    height: TOUCH - 12,
    borderRadius: (TOUCH - 12) / 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
    backgroundColor: color.coralSoft,
    boxShadow: depth.chip,
    backgroundImage: sheen.light,
  },
  addLabel: {
    ...type.label,
    fontFamily: font.bold,
    color: color.graphite,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  qty: {
    ...type.label,
    minWidth: 16,
    textAlign: "center",
    color: color.text,
  },
  round: {
    width: TOUCH - 12,
    height: TOUCH - 12,
    borderRadius: (TOUCH - 12) / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  roundAccent: {
    backgroundColor: color.coral,
    boxShadow: depth.coralGlow,
    backgroundImage: sheen.coral,
  },
  roundPlain: {
    backgroundColor: color.muted,
    boxShadow: depth.chip,
    backgroundImage: sheen.light,
  },
});
