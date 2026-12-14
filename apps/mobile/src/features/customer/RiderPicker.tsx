import { centavosToPhp, formatRatingAverage } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import {
  Card,
  EmptyState,
  Icon,
  KitButton,
  color,
  font,
  radius,
  space,
  type,
  depth,
  sheen,
} from "@/components/kit";
import type { NearbyRider } from "@/lib/errands";

import { TIER, peso } from "./catalog";

type RiderPickerProps = {
  /** Pabili: how much each rider can front. Padeliver needs no cash (F3.1). */
  showFloat?: boolean;
  riders: NearbyRider[] | null;
  matching: boolean;
  selectingId: string | null;
  onSelect: (riderId: string) => void;
  onRefresh: () => void;
};

function distance(m: number) {
  return m < 1000 ? `${Math.round(m)} m away` : `${(m / 1000).toFixed(1)} km away`;
}

/** Nearby eligible riders as cards; one "Select" per rider. */
export function RiderPicker({ riders, matching, selectingId, onSelect, onRefresh, showFloat = true }: RiderPickerProps) {
  if (matching) {
    return (
      <Card>
        <EmptyState icon="navigate-outline" loading title="Finding riders near you…" />
      </Card>
    );
  }

  // Not matching and no list: the last search failed (GPS or network).
  if (!riders) {
    return (
      <Card>
        <EmptyState
          icon="cloud-offline-outline"
          title="Couldn't load nearby riders"
          body="Check your location and connection, then try again."
          action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={onRefresh} />}
        />
      </Card>
    );
  }

  if (riders.length === 0) {
    return (
      <Card>
        <EmptyState
          icon="moon-outline"
          title="No riders available right now"
          body="Riders appear here when they're online nearby with enough cash for your budget. Try again in a minute."
          action={<KitButton variant="outline" icon="refresh" label="Check again" onPress={onRefresh} />}
        />
      </Card>
    );
  }

  return (
    <View style={{ gap: space.md }}>
      {riders.map((rider) => {
        const tier = TIER[rider.vehicleTier] ?? { label: `Tier ${rider.vehicleTier}`, icon: "bicycle" as const };
        return (
          <Card key={rider.riderId} style={styles.row}>
            <View style={styles.avatar}>
              <Icon name={tier.icon} size={24} color={color.graphite} />
            </View>
            <View style={styles.info}>
              <View style={styles.nameRow}>
                {rider.sukiName ? (
                  // F9.5 — the customer's suki: their name, a heart. Still listed by distance like everyone.
                  <Icon name="heart" size={14} color={color.coral} />
                ) : null}
                <Text
                  style={styles.name}
                  numberOfLines={1}
                  accessibilityLabel={rider.sukiName ? `${rider.sukiName}, your suki` : undefined}
                >
                  {rider.sukiName ?? tier.label}
                </Text>
                {rider.ratingAverage != null && rider.ratingCount != null ? (
                  <View
                    style={styles.rating}
                    accessible
                    accessibilityLabel={`Rated ${formatRatingAverage(rider.ratingAverage)} out of 5 from ${rider.ratingCount} ratings`}
                  >
                    <Icon name="star" size={12} color={color.coral} />
                    <Text style={styles.ratingText}>
                      {formatRatingAverage(rider.ratingAverage)}
                      <Text style={styles.ratingCount}> ({rider.ratingCount})</Text>
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.detail}>
                {rider.sukiName ? `${tier.label} · ` : ""}
                {showFloat
                  ? `${distance(rider.distanceMeters)} · can front ${peso(centavosToPhp(rider.availableFloatCentavos))}`
                  : distance(rider.distanceMeters)}
              </Text>
              {rider.feeCentavos != null ? (
                <Text style={styles.fee}>Delivery {peso(centavosToPhp(rider.feeCentavos))}</Text>
              ) : null}
            </View>
            <KitButton
              variant="blue"
              label="Select"
              onPress={() => onSelect(rider.riderId)}
              loading={selectingId === rider.riderId}
              disabled={selectingId != null}
            />
          </Card>
        );
      })}
      <KitButton variant="quiet" icon="refresh" label="Refresh list" onPress={onRefresh} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coralSoft,
    boxShadow: depth.chip,
    backgroundImage: sheen.light,
  },
  info: {
    flex: 1,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  name: {
    ...type.label,
    color: color.text,
    flexShrink: 1,
  },
  rating: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  ratingText: {
    ...type.caption,
    fontFamily: font.bold,
    color: color.text,
  },
  ratingCount: {
    fontFamily: font.regular,
    color: color.textMuted,
  },

  fee: {
    ...type.label,
    color: color.text,
    marginTop: 2,
  },
  detail: {
    ...type.caption,
    color: color.textMuted,
    marginTop: 2,
  },
});
