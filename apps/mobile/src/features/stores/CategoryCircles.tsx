import { Animated, Pressable, ScrollView, StyleSheet, Text } from "react-native";

import { Icon, color, font, space, type, usePop, usePressDepth, type IconName } from "@/components/kit";

type Category = { value: string; label: string; icon: IconName };

type CategoryCirclesProps = {
  categories: Category[];
  selected: string | null;
  /** Tapping the selected one clears the filter. */
  onSelect: (value: string | null) => void;
  /** Each circle opens something instead of staying selected. */
  asLinks?: boolean;
};

/** Round category buttons with labels ("Burger · Sea Food · Dessert"). */
export function CategoryCircles({ categories, selected, onSelect, asLinks = false }: CategoryCirclesProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole={asLinks ? undefined : "radiogroup"}
      contentContainerStyle={styles.row}
      style={{ marginHorizontal: -space.xl }}
    >
      {categories.map((c) => (
        <Circle
          key={c.value}
          category={c}
          selected={selected === c.value}
          asLink={asLinks}
          onPress={() => onSelect(selected === c.value ? null : c.value)}
        />
      ))}
    </ScrollView>
  );
}

function Circle({
  category,
  selected,
  asLink,
  onPress,
}: {
  category: Category;
  selected: boolean;
  asLink: boolean;
  onPress: () => void;
}) {
  const press = usePressDepth({ sink: 0.92 });
  const pop = usePop(selected);
  return (
    <Pressable
      accessibilityRole={asLink ? "button" : "radio"}
      accessibilityLabel={category.label}
      accessibilityState={asLink ? undefined : { selected, checked: selected }}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      style={styles.item}
    >
      <Animated.View style={[styles.circle, selected && styles.circleOn, press.style]}>
        <Animated.View style={pop}>
          <Icon name={category.icon} size={26} color={selected ? color.white : color.text} />
        </Animated.View>
      </Animated.View>
      <Text style={[styles.label, selected && styles.labelOn]}>{category.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: space.md,
    paddingHorizontal: space.xl,
  },
  item: {
    alignItems: "center",
    gap: space.sm,
    width: 68,
  },
  circle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.border,
  },
  circleOn: {
    backgroundColor: color.blue,
    borderColor: color.blue,
  },
  label: {
    ...type.caption,
    fontFamily: font.semibold,
    color: color.text,
  },
  labelOn: {
    color: color.text,
    fontFamily: font.extrabold,
  },
});
