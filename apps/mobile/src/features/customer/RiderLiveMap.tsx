import { ErrandStatus, PHASE1_BOGO, RequestKind } from "@norte/shared";
import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Card, Icon, color, radius, space, type } from "@/components/kit";
import { NorteMap } from "@/features/map/NorteMap";
import type { MapPin } from "@/features/map/map-html";
import { PinKey } from "@/features/map/PinKey";
import type { ErrandRow } from "@/lib/errands";
import { riderDistanceLabel, trackingCaption } from "@/lib/rider-tracking-core";
import { useRiderPosition } from "@/lib/rider-tracking";

/** One id for the whole visit: the native map and the WebView both move a pin with the same id in place. */
const RIDER_PIN_ID = "rider:live";

/**
 * F5.3 — the customer's errand on a map: the store / pickup, the drop-off and, while the rider is on the way, the
 * rider, polled every 15 s (`useRiderPosition`). The map loads once per visit; only the rider pin moves.
 */
export function RiderLiveMap({ errand }: { errand: ErrandRow }) {
  const { view, mode } = useRiderPosition(errand);
  const waitingForPickup = errand.kind === RequestKind.Padeliver && errand.status === ErrandStatus.Confirmed;

  // Ticks the "Updated Xs ago" line between polls (only while there is a fix to age).
  const [now, setNow] = useState(() => Date.now());
  const live = view.state === "live";
  useEffect(() => {
    if (!live || mode !== "poll") return;
    const t = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(t);
  }, [live, mode]);

  const { pickupPoint, dropoffPoint } = errand;
  const placePins = useMemo<MapPin[]>(
    () => [
      ...(pickupPoint ? [{ id: "pickup", kind: "pickup" as const, lng: pickupPoint.lng, lat: pickupPoint.lat }] : []),
      ...(dropoffPoint ? [{ id: "dropoff", kind: "dropoff" as const, lng: dropoffPoint.lng, lat: dropoffPoint.lat }] : []),
    ],
    [pickupPoint, dropoffPoint],
  );
  const riderLng = live ? view.fix.lng : null;
  const riderLat = live ? view.fix.lat : null;
  const pins = useMemo<MapPin[]>(
    () =>
      riderLng != null && riderLat != null
        ? [...placePins, { id: RIDER_PIN_ID, kind: "rider", lng: riderLng, lat: riderLat }]
        : placePins,
    [placePins, riderLng, riderLat],
  );

  // Read once by the map (later changes are ignored): open on the drop-off, then fit the pins.
  const [center] = useState(() => dropoffPoint ?? pickupPoint ?? PHASE1_BOGO.mapCenter);
  // A fix that came after the last tick is aged from when it came, never from an older clock.
  const caption = trackingCaption(view, live ? Math.max(now, view.fix.receivedAtMs) : now, waitingForPickup);

  const distance = live ? riderDistanceLabel(errand, view.fix) : null;

  return (
    <Card flush style={styles.card}>
      <NorteMap
        initialCenter={center}
        initialZoom={14}
        interactive={false}
        cooperative
        pins={pins}
        fitPins
        style={styles.map}
        accessibilityLabel={
          live ? "Map of your errand with your rider's location" : "Map of your errand: the store and your drop-off"
        }
      />
      <View style={styles.legend}>
        {pickupPoint ? <PinKey kind="pickup" label={errand.kind === RequestKind.Padeliver ? "Pickup" : "Store"} /> : null}
        {dropoffPoint ? <PinKey kind="dropoff" label="Your drop-off" /> : null}
        {live ? <PinKey kind="rider" label="Your rider" /> : null}
      </View>
      {/* Outside the live region below: it changes every 15 s, too often to be read out. */}
      {distance ? <Text style={styles.distance}>{distance}</Text> : null}
      <View style={styles.caption} accessibilityLiveRegion="polite">
        {caption.tone === "live" ? (
          <View style={styles.liveDot} />
        ) : (
          <Icon
            name={caption.tone === "warning" ? "alert-circle-outline" : view.state === "live" ? "time-outline" : "navigate-outline"}
            size={14}
            color={caption.tone === "warning" ? color.warning : color.textMuted}
          />
        )}
        <Text
          style={[styles.captionText, caption.tone === "warning" && { color: color.warning }]}
          numberOfLines={2}
        >
          {caption.tone === "live" ? "Live: your rider's location" : caption.text}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: "hidden",
  },
  map: {
    height: 220,
  },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: space.md,
    rowGap: space.xs,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
  },
  distance: {
    ...type.section,
    color: color.text,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
  },
  caption: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  captionText: {
    ...type.caption,
    color: color.textMuted,
    flex: 1,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: color.success,
  },
});
