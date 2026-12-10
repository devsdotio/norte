import { PHASE1_BOGO } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import { Card, Icon, StatusPill, color, font, space, type } from "@/components/kit";

import type { Store } from "./data";
import { StoreBanner } from "./StoreBanner";

/** Store in the Home list ("Popular near you"). The whole card tilts on press. */
export function StoreCard({ store, onPress }: { store: Store; onPress: () => void }) {
  return (
    <Card flush onPress={onPress} accessibilityLabel={`${store.name}, ${store.tagline}, rated ${store.rating}`}>
      <StoreBanner tone={store.tone} icon={store.icon} height={132} rounded>
        <View style={styles.pillSpot}>
          <StatusPill tone="coral" icon="bicycle" label={`From ₱${PHASE1_BOGO.deliveryFeeBasePhp} delivery`} />
        </View>
      </StoreBanner>
      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={1}>
          {store.name}
        </Text>
        <Text style={styles.tagline} numberOfLines={1}>
          {store.tagline}
        </Text>
        <View style={styles.meta}>
          <Icon name="star" size={14} color={color.coral} />
          <Text style={styles.metaStrong}>{store.rating.toFixed(1)}</Text>
          <Text style={styles.dot}>•</Text>
          <Icon name="time-outline" size={14} color={color.textMuted} />
          <Text style={styles.metaText}>{`${store.etaMin[0]}–${store.etaMin[1]} min`}</Text>
          <Text style={styles.dot}>•</Text>
          <Text style={styles.metaText} numberOfLines={1}>
            {store.area}
          </Text>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  pillSpot: {
    position: "absolute",
    left: space.md,
    top: space.md,
  },
  body: {
    padding: space.lg,
    gap: 2,
  },
  name: {
    ...type.section,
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
