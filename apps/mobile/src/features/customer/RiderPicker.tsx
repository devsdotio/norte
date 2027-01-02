import { PHASE1_BOGO, centavosToPhp, formatRatingAverage } from "@norte/shared";
import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { NorteArt } from "@/components/art";
import {
  Card,
  EmptyState,
  FadeIn,
  Icon,
  KitButton,
  Notice,
  Segmented,
  color,
  font,
  radius,
  space,
  staggerDelay,
  type,
} from "@/components/kit";
import { NorteMap } from "@/features/map/NorteMap";
import type { MapPin } from "@/features/map/map-html";
import type { NearbyRider } from "@/lib/errands";

import { TIER, peso } from "./catalog";

/** F2.8 — what the Fastest rider button shows (the screen owns the polling). */
export type FastestRiderProps = {
  /** Only when every offered rider has the same fee (store → drop-off basis, ADR-027). */
  enabled: boolean;
  status: "idle" | "offers_open" | "fallback";
  /** Seconds until the open offers close (null before they start / on fallback). */
  secondsLeft: number | null;
  round: number | null;
  busy: boolean;
  onRequest: () => void;
};

type RiderPickerProps = {
  riders: NearbyRider[] | null;
  matching: boolean;
  selectingId: string | null;
  onSelect: (riderId: string) => void;
  onRefresh: () => void;
  /** F2.8 — Fastest rider. Null in the Padeliver form or when not used. */
  fastest?: FastestRiderProps | null;
  /** The errand's pins for the picker map (store and drop-off). */
  mapPins?: MapPin[];
  /** F9.1: what the customer's voucher takes off a rider's fee (0 without one). */
  discountFor?: (feeCentavos: number) => number;
};

const NO_PINS: MapPin[] = [];

function distance(m: number) {
  return m < 1000 ? `${Math.round(m)} m away` : `${(m / 1000).toFixed(1)} km away`;
}

export function clock(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = Math.max(0, seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Nearby eligible riders as cards; one "Select" per rider. Map/list toggle and Fastest rider (F2.8). */
export function RiderPicker({
  riders,
  matching,
  selectingId,
  onSelect,
  onRefresh,
  fastest = null,
  mapPins = NO_PINS,
  discountFor,
}: RiderPickerProps) {
  const [view, setView] = useState<"list" | "map">("list");
  const [selectedRiderId, setSelectedRiderId] = useState<string | null>(null);
  const riderPins = useMemo<MapPin[]>(
    () =>
      (riders ?? []).flatMap((r) =>
        r.snapLng != null && r.snapLat != null
          ? [{ id: `rider:${r.riderId}`, kind: "rider" as const, lng: r.snapLng, lat: r.snapLat }]
          : [],
      ),
    [riders],
  );
  // Stable while the list is unchanged, so picking a rider does not refit the map.
  const pins = useMemo<MapPin[]>(() => [...mapPins, ...riderPins], [mapPins, riderPins]);
  function onPinPress(pinId: string) {
    if (!pinId.startsWith("rider:")) return;
    setSelectedRiderId(pinId.slice("rider:".length));
  }

  if (matching) {
    return (
      <Card>
        <EmptyState
          icon="navigate-outline"
          art={<NorteArt name="iconFinding" size={96} label="" />}
          loading
          title="Finding riders near you…"
        />
      </Card>
    );
  }

  // Not matching and no list: the last search failed (GPS or network).
  if (!riders) {
    return (
      <Card>
        <EmptyState
          icon="cloud-offline-outline"
          art={<NorteArt name="offline" size={160} label="" />}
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
          art={<NorteArt name="empty" size={180} label="" />}
          title="No riders available right now"
          body="Riders appear here when they're online nearby with enough cash for your budget. Try again in a minute."
          action={<KitButton variant="outline" icon="refresh" label="Check again" onPress={onRefresh} />}
        />
      </Card>
    );
  }

  const canMap = riderPins.length > 0;
  const center = mapPins[0] ?? riderPins[0] ?? { lng: PHASE1_BOGO.mapCenter.lng, lat: PHASE1_BOGO.mapCenter.lat };

  const cards = riders.map((rider, i) => {
    const tier = TIER[rider.vehicleTier] ?? { label: `Tier ${rider.vehicleTier}`, icon: "bicycle" as const };
    const selected = selectedRiderId === rider.riderId;
    return (
      <FadeIn key={rider.riderId} delay={staggerDelay(i)}>
        <Card style={[styles.row, selected && styles.rowSelected]}>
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
              {/* No rider cash here (audit 2026-12-21): every listed rider can already front the budget. */}
              {distance(rider.distanceMeters)}
            </Text>
            {rider.feeCentavos != null ? (
              <Text style={styles.fee}>
                Delivery {peso(centavosToPhp(rider.feeCentavos - (discountFor?.(rider.feeCentavos) ?? 0)))}
                {discountFor?.(rider.feeCentavos) ? " with your voucher" : ""}
              </Text>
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
      </FadeIn>
    );
  });

  return (
    <View style={{ gap: space.md }}>
      {fastest?.enabled && fastest.status === "idle" ? (
        <View style={{ gap: space.sm, marginBottom: space.sm }}>
          <KitButton
            variant="blue"
            icon="flash"
            label="Send to the nearest riders"
            onPress={fastest.onRequest}
            loading={fastest.busy}
          />
          <Text style={styles.fastestHint}>
            {`Offers go to the closest ${PHASE1_BOGO.fastestRiderOffers} riders within ${
              PHASE1_BOGO.fastestRiderRadiusMeters / 1000
            } km for ${PHASE1_BOGO.fastestRiderOfferSeconds} seconds. First to accept gets it.`}
          </Text>
        </View>
      ) : null}
      {fastest?.enabled && fastest.status === "offers_open" ? (
        <Notice tone="info">
          {`Offering this errand to the nearest riders${fastest.round === 2 ? " (wider area)" : ""}. ${
            fastest.secondsLeft != null ? `${clock(fastest.secondsLeft)} left. ` : ""
          }You can still pick a rider below.`}
        </Notice>
      ) : null}
      {fastest?.enabled && fastest.status === "fallback" ? (
        <Notice tone="info">No rider took it in time. Pick a rider from the list below.</Notice>
      ) : null}

      {canMap ? (
        <Segmented
          accessibilityLabel="How to choose a rider"
          value={view}
          onChange={setView}
          segments={[
            { key: "list", label: "List" },
            { key: "map", label: "Map" },
          ]}
        />
      ) : null}

      {canMap && view === "map" ? (
        <Card flush style={styles.mapCard}>
          <NorteMap
            initialCenter={center}
            initialZoom={14}
            interactive={false}
            cooperative
            pins={pins}
            fitPins
            onPinPress={onPinPress}
            style={styles.map}
            accessibilityLabel="Map of nearby riders"
          />
          <Text style={styles.mapHint}>
            Riders are shown by area, not their exact spot. Tap a rider marker to highlight their card.
          </Text>
        </Card>
      ) : null}

      {view === "list" || !canMap ? (
        cards
      ) : (
        <View style={{ gap: space.md }}>{cards}</View>
      )}

      <KitButton variant="quiet" icon="refresh" label="Refresh list" onPress={onRefresh} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    // Its own border, which turns blue when chosen, in place of the card's edge.
    borderWidth: 1.5,
    borderColor: color.border,
    boxShadow: "none",
  },
  rowSelected: {
    borderColor: color.blue,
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
  fastestHint: {
    ...type.caption,
    color: color.textMuted,
  },
  mapCard: {
    overflow: "hidden",
  },
  map: {
    height: 220,
  },
  mapHint: {
    ...type.caption,
    color: color.textMuted,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
});
