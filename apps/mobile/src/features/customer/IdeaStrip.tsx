import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Icon, IconTile, color, edge, font, radius, space, type, usePressDepth } from "@/components/kit";

import type { HomeIdea } from "./home-ideas";

const CARD_WIDTH = 148;

/** Home's ready-made lists: one card per idea, the one for this time of day first. */
export function IdeaStrip({ ideas, onPick }: { ideas: HomeIdea[]; onPick: (idea: HomeIdea) => void }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      decelerationRate="fast"
      snapToInterval={CARD_WIDTH + space.md}
      snapToAlignment="start"
      style={{ marginHorizontal: -space.xl }}
      contentContainerStyle={{ gap: space.md, paddingHorizontal: space.xl }}
    >
      {ideas.map((idea, i) => (
        <IdeaCard key={idea.id} idea={idea} first={i === 0} onPress={() => onPick(idea)} />
      ))}
    </ScrollView>
  );
}

function IdeaCard({ idea, first, onPress }: { idea: HomeIdea; first: boolean; onPress: () => void }) {
  const press = usePressDepth();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${idea.label}: ${idea.items.join(", ")}`}
      accessibilityHint="Starts a Shop order with this list"
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
    >
      <Animated.View style={[styles.card, press.style]}>
        {/* The same picture again, large and cropped in the corner, as on the store cards. */}
        <View style={styles.stamp} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Icon name={idea.icon} size={92} color={first ? color.coralSoft : color.infoSoft} />
        </View>
        <IconTile icon={idea.icon} tone={first ? "coral" : "blue"} />
        <View style={styles.words}>
          <Text style={styles.label} numberOfLines={1}>
            {idea.label}
          </Text>
          <Text style={styles.items} numberOfLines={2}>
            {idea.items.join(", ")}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: CARD_WIDTH,
    // All as tall as the longest list in the row.
    flexGrow: 1,
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: color.card,
    boxShadow: edge,
    overflow: "hidden",
  },
  stamp: {
    position: "absolute",
    top: -22,
    right: -22,
  },
  words: {
    gap: 2,
  },
  label: {
    ...type.label,
    fontFamily: font.bold,
    color: color.text,
  },
  items: {
    ...type.caption,
    color: color.textMuted,
  },
});
