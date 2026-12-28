import { storeCategoryLabel } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import { Card, font, space, type, color } from "@/components/kit";
import type { DirectoryStore } from "@/lib/stores";

import { storeLook } from "./categories";
import { StoreBanner } from "./StoreBanner";

/** Width of a store card in the Home row (scrolls sideways). */
export const STORE_CARD_WIDTH = 216;

/**
 * A listed store in the Home row (F2.7): name, kind and landmark, and "Popular" for the most ordered in Bogo.
 * No ratings or prices (merchants are Phase 2).
 */
export function StoreCard({
  store,
  popular = false,
  onPress,
}: {
  store: DirectoryStore;
  popular?: boolean;
  onPress: () => void;
}) {
  const look = storeLook(store.category);
  const kind = storeCategoryLabel(store.category);
  return (
    <View style={styles.wrap}>
      <Card flush onPress={onPress} accessibilityLabel={`${store.name}, ${kind}${popular ? ", popular" : ""}${store.note ? `, ${store.note}` : ""}`}
      >
        <StoreBanner tone={look.tone} icon={look.icon} height={92} rounded />
        <View style={styles.body}>
          <View style={styles.titleRow}>
            <Text style={styles.name} numberOfLines={1}>
              {store.name}
            </Text>
            {popular ? <Text style={styles.popular}>Popular</Text> : null}
          </View>
          <Text style={styles.detail} numberOfLines={1}>
            {store.note ? `${kind} · ${store.note}` : kind}
          </Text>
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
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  name: {
    ...type.label,
    fontFamily: font.bold,
    color: color.text,
    flexShrink: 1,
  },
  popular: {
    ...type.caption,
    color: color.blue,
  },
  detail: {
    ...type.caption,
    color: color.textMuted,
  },
});
