import { router, type Href } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { HeaderPigeon, NorteArt, type ArtName } from "@/components/art";
import {
  AppHeader,
  AppScreen,
  Card,
  Icon,
  Section,
  StatusPill,
  color,
  radius,
  space,
  type,
  type IconName,
} from "@/components/kit";

type Service = {
  key: string;
  name: string;
  blurb: string;
  icon: IconName;
  /** Animated icon, shown in place of `icon`. */
  art?: ArtName;
  /** Where the card goes; none = not available yet. */
  onPress?: () => void;
  badge?: string;
};

const SERVICES: Service[] = [
  {
    key: "pabili",
    name: "Shop",
    blurb: "We buy it for you",
    icon: "basket-outline",
    art: "iconShop",
    onPress: () => router.push("/request?kind=pabili" as Href),
  },
  {
    key: "padeliver",
    name: "Delivery",
    blurb: "Pick up & deliver",
    icon: "cube-outline",
    art: "iconDelivery",
    // F3.1 — the request form in Padeliver mode.
    onPress: () => router.push({ pathname: "/request", params: { kind: "padeliver" } } as unknown as Href),
  },
  { key: "sakay", name: "Sakay", blurb: "Motorcycle ride", icon: "bicycle", badge: "Soon" },
  { key: "barkada", name: "Barkada", blurb: "Group ride", icon: "people-outline", badge: "Soon" },
];

/** Services hub (center tab): every Norte vertical, available or upcoming. */
export default function ServicesScreen() {
  return (
    <AppScreen
      pinHeader
      stickyColor={color.blue}
      header={<AppHeader tone="blue" eyebrow="Norte · Bogo City" title="Services" right={<HeaderPigeon name="delivery" />} />}
    >
      <Section key="all" title="What can we do for you?">
        <View style={styles.grid}>
          {SERVICES.map((s) => (
            <View key={s.key} style={styles.cell}>
              <Card
                onPress={s.onPress}
                accessibilityLabel={`${s.name}, ${s.blurb}${s.badge ? `, ${s.badge}` : ""}`}
                style={[styles.card, !s.onPress && styles.cardMuted]}
              >
                {s.art ? (
                  <NorteArt name={s.art} size={52} label="" style={styles.art} />
                ) : (
                  <View style={styles.iconTile}>
                    <Icon name={s.icon} size={26} color={color.graphite} />
                  </View>
                )}
                <Text style={styles.name}>{s.name}</Text>
                <Text style={styles.blurb}>{s.blurb}</Text>
                <View style={styles.badgeRow}>
                  {s.badge ? (
                    <StatusPill tone="muted" label={s.badge} />
                  ) : (
                    <StatusPill tone="coral" icon="arrow-forward" label="Order" />
                  )}
                </View>
              </Card>
            </View>
          ))}
        </View>
      </Section>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginHorizontal: -space.xs - 2,
  },
  cell: {
    width: "50%",
    padding: space.xs + 2,
  },
  card: {
    minHeight: 176,
    gap: space.xs,
  },
  cardMuted: {
    opacity: 0.85,
  },
  iconTile: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.muted,
    marginBottom: space.sm,
  },
  art: {
    marginBottom: space.sm,
  },
  name: {
    ...type.section,
    color: color.text,
  },
  blurb: {
    ...type.caption,
    color: color.textMuted,
  },
  badgeRow: {
    marginTop: "auto",
    paddingTop: space.md,
  },
});
