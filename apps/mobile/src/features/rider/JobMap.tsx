import { PHASE1_BOGO, formatDistance } from "@norte/shared";
import { useMemo } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";

import { KitButton, color, radius, space, type } from "@/components/kit";
import type { ErrandRow } from "@/lib/errands";
import type { MapPin } from "@/features/map/map-html";
import { directionsUrl } from "@/features/map/navigation";
import { NorteMap } from "@/features/map/NorteMap";

type JobMapProps = {
  job: ErrandRow;
  /** Show "Navigate" buttons (accepted jobs only). */
  navigate?: boolean;
  height?: number;
};

/** The job's store and drop-off pins, read-only (F3.3). Nothing for errands without pins. */
export function JobMap({ job, navigate = false, height = 150 }: JobMapProps) {
  const pins = useMemo<MapPin[]>(() => {
    const list: MapPin[] = [];
    if (job.pickupPoint) list.push({ id: "store", kind: "pickup", ...job.pickupPoint });
    if (job.dropoffPoint) list.push({ id: "dropoff", kind: "dropoff", ...job.dropoffPoint });
    return list;
  }, [job.pickupPoint, job.dropoffPoint]);

  if (pins.length === 0) return null;
  const pickup = job.pickupPoint;
  const dropoff = job.dropoffPoint;

  return (
    <View style={{ gap: space.sm }}>
      <NorteMap
        initialCenter={pins[0] ?? PHASE1_BOGO.mapCenter}
        interactive={false}
        pins={pins}
        fitPins
        style={[styles.map, { height }]}
        accessibilityLabel={pickup ? "Map of the store and drop-off" : "Map of the drop-off"}
      />
      <Text style={styles.legend}>
        {pickup ? "Blue: store · Coral: drop-off" : "Coral: drop-off · any nearby store"}
        {job.distanceMeters != null ? ` · ${formatDistance(job.distanceMeters)} store to drop-off` : ""}
      </Text>
      {navigate ? (
        <View style={styles.buttons}>
          {pickup ? (
            <KitButton
              flex
              variant="outline"
              icon="navigate-outline"
              label="To store"
              onPress={() => void Linking.openURL(directionsUrl(pickup))}
            />
          ) : null}
          {dropoff ? (
            <KitButton
              flex
              variant="outline"
              icon="navigate"
              label="To drop-off"
              onPress={() => void Linking.openURL(directionsUrl(dropoff))}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  map: { borderRadius: radius.md },
  legend: { ...type.caption, color: color.textMuted },
  buttons: { flexDirection: "row", gap: space.sm },
});
