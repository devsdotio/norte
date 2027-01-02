import { formatRatingAverage } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import { Card, Icon, color, font, radius, space, type } from "@/components/kit";
import { MessageButton } from "@/features/chat/MessageButton";

/** The rider on an open errand. `rating` is null until they have enough ratings to show (F7.3). */
export type ActiveRider = { name: string | null; rating: { average: number; count: number } | null };

/** Who is doing the errand, with their chat one tap away. */
export function RiderCard({ errandId, rider }: { errandId: string; rider: ActiveRider | null }) {
  const rating = rider?.rating;
  return (
    <Card style={styles.row}>
      <View style={styles.avatar}>
        <Icon name="bicycle" size={24} color={color.graphite} />
      </View>
      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={1}>
          {rider?.name ?? "Your rider"}
        </Text>
        <View style={styles.meta}>
          {rating ? (
            <View
              style={styles.rating}
              accessible
              accessibilityLabel={`Rated ${formatRatingAverage(rating.average)} out of 5 from ${rating.count} ratings`}
            >
              <Icon name="star" size={12} color={color.coral} />
              <Text style={styles.ratingText}>
                {formatRatingAverage(rating.average)}
                <Text style={styles.detail}> ({rating.count})</Text>
              </Text>
            </View>
          ) : null}
          {rider?.name ? <Text style={styles.detail}>{rating ? "· Your rider" : "Your rider"}</Text> : null}
        </View>
      </View>
      <MessageButton compact errandId={errandId} />
    </Card>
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
  },
  info: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  name: {
    ...type.label,
    color: color.text,
  },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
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
  detail: {
    ...type.caption,
    color: color.textMuted,
  },
});
