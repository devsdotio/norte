import { StyleSheet, Text, View } from "react-native";

import { NorteArt } from "@/components/art";
import { Card, Icon, color, font, space, type } from "@/components/kit";

/** The end of Home: nothing listed fits, so say it in your own words. The pigeon ticks off the list. */
export function DescribeErrandCard({ onPress }: { onPress: () => void }) {
  return (
    <Card
      onPress={onPress}
      accessibilityLabel="Describe any errand. Not listed? Tell us what you need and a rider buys it for you."
      style={styles.card}
    >
      <View style={styles.words}>
        <Text style={styles.title}>Not listed?</Text>
        <Text style={styles.body}>Tell us what you need and a rider buys it for you.</Text>
        <View style={styles.link}>
          <Text style={styles.linkText}>Describe any errand</Text>
          <Icon name="arrow-forward" size={16} color={color.blue} />
        </View>
      </View>
      <NorteArt name="shop" size={124} label="" />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  words: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    ...type.section,
    color: color.text,
  },
  body: {
    ...type.caption,
    color: color.textMuted,
    marginTop: space.xs,
  },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    marginTop: space.md,
  },
  linkText: {
    ...type.label,
    fontFamily: font.bold,
    color: color.blue,
    flexShrink: 1,
  },
});
