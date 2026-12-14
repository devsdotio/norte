import { errandsTogetherLabel, sortSukis, sukiAvailabilityLabel, sukiFirstName } from "@norte/shared";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Icon, color, depth, font, radius, sheen, space, type } from "@/components/kit";
import type { Suki } from "@/lib/suki";

import { TIER } from "./catalog";

type SukiStripProps = {
  sukis: Suki[];
  /** Book an available suki directly. */
  onBook: (suki: Suki) => void;
};

const CARD_WIDTH = 168;

/**
 * F9.5 — Home's "Your suki" row: one card per suki, available first. Each card says who, whether they can
 * take a job now, and what a tap does ("Book Ana"). Busy and offline
 * sukis stay visible but flat, with the reason in place of the button.
 */
export function SukiStrip({ sukis, onBook }: SukiStripProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      decelerationRate="fast"
      snapToInterval={CARD_WIDTH + space.sm}
      snapToAlignment="start"
      style={{ marginHorizontal: -space.xl }}
      contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.xl, paddingVertical: space.sm }}
    >
      {sortSukis(sukis).map((suki) => (
        <SukiTile key={suki.riderId} suki={suki} onBook={() => onBook(suki)} />
      ))}
    </ScrollView>
  );
}

function SukiTile({ suki, onBook }: { suki: Suki; onBook: () => void }) {
  const tier = TIER[suki.vehicleTier] ?? { label: `Tier ${suki.vehicleTier}`, icon: "bicycle" as const };
  const name = suki.shortName;
  const callName = sukiFirstName(name);
  const available = suki.availability === "available";
  const busy = suki.availability === "busy";
  const state = sukiAvailabilityLabel(suki.availability);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}. ${state}. ${errandsTogetherLabel(suki.errandsTogether)}.`}
      accessibilityHint={available ? `Starts a request that goes straight to ${callName}` : "Can't be booked right now"}
      accessibilityState={{ disabled: !available }}
      disabled={!available}
      onPress={onBook}
      style={({ pressed }) => [styles.card, !available && styles.cardOff, pressed && styles.pressed]}
    >
      <View style={styles.top}>
        <View style={[styles.avatar, !available && styles.avatarOff]}>
          <Icon name={tier.icon} size={20} color={available ? color.graphite : color.textSubtle} />
          <View
            style={[
              styles.dot,
              { backgroundColor: available ? color.success : busy ? color.warning : color.textSubtle },
            ]}
          />
        </View>
        <Icon name="heart" size={16} color={available ? color.coral : color.textSubtle} />
      </View>

      <View style={styles.names}>
        <Text style={[styles.name, !available && styles.nameOff]} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {errandsTogetherLabel(suki.errandsTogether)}
        </Text>
      </View>

      {available ? (
        <View style={styles.cta}>
          <Text style={styles.ctaText} numberOfLines={1}>
            Book {callName}
          </Text>
          <Icon name="arrow-forward" size={14} color={color.graphite} />
        </View>
      ) : (
        <View style={styles.stateRow}>
          <Icon name={busy ? "time-outline" : "moon-outline"} size={14} color={color.textMuted} />
          <Text style={styles.state} numberOfLines={1}>
            {state}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: CARD_WIDTH,
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.lg,
    // Soft 3D, like a resting card: a light top edge and a faint ambient shadow.
    backgroundColor: color.card,
    boxShadow: depth.card,
    backgroundImage: sheen.light,
  },
  cardOff: {
    // Not bookable now: flat, sitting in the page.
    backgroundColor: color.muted,
    boxShadow: "none",
    backgroundImage: "none",
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
  top: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coralSoft,
  },
  avatarOff: {
    backgroundColor: color.card,
  },
  dot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: color.card,
  },
  names: {
    gap: 1,
    minHeight: 38,
  },
  name: {
    ...type.label,
    fontFamily: font.bold,
    color: color.text,
  },
  nameOff: {
    color: color.textMuted,
  },
  meta: {
    ...type.caption,
    fontSize: 12,
    color: color.textMuted,
  },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    minHeight: 36,
    borderRadius: radius.pill,
    backgroundColor: color.coral,
  },
  ctaText: {
    fontFamily: font.bold,
    fontSize: 14,
    color: color.graphite,
  },
  stateRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    minHeight: 36,
  },
  state: {
    ...type.caption,
    fontFamily: font.semibold,
    color: color.textMuted,
  },
});
