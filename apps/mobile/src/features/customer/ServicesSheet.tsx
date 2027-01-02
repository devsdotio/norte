import { router, type Href } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { NorteArt, type ArtName } from "@/components/art";
import { Card, Icon, Sheet, StatusPill, color, radius, space, type, type IconName } from "@/components/kit";

type Service = {
  key: string;
  name: string;
  blurb: string;
  icon: IconName;
  /** Animated icon, shown in place of `icon`. */
  art?: ArtName;
  /** The order form it opens; none = not available yet. */
  href?: string;
};

const SERVICES: Service[] = [
  { key: "pabili", name: "Shop", blurb: "We buy it for you", icon: "basket-outline", art: "iconShop", href: "/request?kind=pabili" },
  {
    key: "padeliver",
    name: "Delivery",
    blurb: "Pick up & deliver",
    icon: "cube-outline",
    art: "iconDelivery",
    // F3.1 — the request form in Padeliver mode.
    href: "/request?kind=padeliver",
  },
  { key: "sakay", name: "Sakay", blurb: "Motorcycle ride", icon: "bicycle" },
  { key: "barkada", name: "Barkada", blurb: "Group ride", icon: "people-outline" },
];

/** Every Norte service, available or upcoming, over the current tab. Opened by the raised centre button. */
export function ServicesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title="What can we do for you?" onClose={onClose}>
      <View style={styles.grid}>
        {SERVICES.map((s) => {
          const { href } = s;
          return (
            <View key={s.key} style={styles.cell}>
              <Card
                onPress={
                  href
                    ? () => {
                        onClose();
                        router.push(href as Href);
                      }
                    : undefined
                }
                accessibilityLabel={`${s.name}, ${s.blurb}`}
                style={styles.card}
              >
                <View style={styles.top}>
                  {s.art ? (
                    <NorteArt name={s.art} size={48} label="" />
                  ) : (
                    <View style={styles.iconTile}>
                      <Icon name={s.icon} size={24} color={color.textMuted} />
                    </View>
                  )}
                  {href ? null : <StatusPill tone="muted" label="Soon" />}
                </View>
                <Text style={styles.name}>{s.name}</Text>
                <Text style={styles.blurb}>{s.blurb}</Text>
              </Card>
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    // Room for the cards' outline, which the sheet's scroll area would clip.
    padding: 1,
    rowGap: space.md,
    justifyContent: "space-between",
  },
  cell: {
    width: "48%",
  },
  card: {
    flexGrow: 1,
  },
  top: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: space.sm,
  },
  iconTile: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.muted,
  },
  name: {
    ...type.label,
    color: color.text,
  },
  blurb: {
    ...type.caption,
    color: color.textMuted,
  },
});
