import { StyleSheet, Text, View } from "react-native";

import { Card, Icon, color, font, space, type } from "@/components/kit";

import type { Store } from "./data";
import { StoreBanner } from "./StoreBanner";

/** Width of a store card in the Home row ("Popular near you", scrolls sideways). */
export const STORE_CARD_WIDTH = 216;

/** Store in the Home row ("Popular near you"). The whole card tilts on press. */
export function StoreCard({ store, onPress }: { store: Store; onPress: () => void }) {
  return (
    <View style={styles.wrap}>
      <Card flush onPress={onPress} accessibilityLabel={`${store.name}, ${store.tagline}, rated ${store.rating}`}>
        <StoreBanner tone={store.tone} icon={store.icon} height={92} rounded />
        <View style={styles.body}>
          <Text style={styles.name} numberOfLines={1}>
            {store.name}
          </Text>
          <Text style={styles.tagline} numberOfLines={1}>
            {store.tagline}
          </Text>
          <View style={styles.meta}>
            <Icon name="star" size={13} color={color.coral} />
            <Text style={styles.metaStrong}>{store.rating.toFixed(1)}</Text>
            <Text style={styles.dot}>•</Text>
            <Icon name="time-outline" size={13} color={color.textMuted} />
            <Text style={styles.metaText} numberOfLines={1}>{`${store.etaMin[0]}–${store.etaMin[1]} min`}</Text>
          </View>
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: STORE_CARD_WIDTH,
  },
  body: {
    paddingHorizontal: space.md,
    paddingVertical: space.md - 2,
    gap: 2,
  },
  name: {
    ...type.label,
    fontFamily: font.bold,
    color: color.text,
  },
  tagline: {
    ...type.caption,
    color: color.textMuted,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    marginTop: space.sm,
  },
  metaStrong: {
    ...type.caption,
    fontFamily: font.bold,
    color: color.text,
  },
  metaText: {
    ...type.caption,
    color: color.textMuted,
    flexShrink: 1,
  },
  dot: {
    ...type.caption,
    color: color.textSubtle,
  },
});
