import type React from "react";
import { RequestKind, type LatLng, type NearbyRiderSummary } from "@norte/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Crossfade, Icon, color, edge, font, radius, space, type, withAlpha } from "@/components/kit";
import { useHeaderCollapse, useScrollLock } from "@/components/kit/AppScreen";
import { LOOP_NATIVE_DRIVER, useReducedMotion } from "@/components/kit/motion";
import { NorteMap, type NorteMapHandle } from "@/features/map/NorteMap";
import type { MapPin } from "@/features/map/map-html";
import type { CustomerAddress } from "@/lib/customer-address";
import { pickHomeMapCenter } from "@/lib/home-map-center";
import { readGrantedPosition } from "@/lib/rider-location";

/**
 * The customer Home header is a live map of riders around the customer's place (approximate: ~250 m cells of 2+
 * riders, no ids). `HomeMapLayer` fills the whole header behind its content (AppHeader `background`). Floating above
 * it: the logo and place title (AppHeader), `HomeMapRecenter` (logo row), `HomeMapWindow` (clear band where the map can be
 * moved) with `HomeMapLive` (riders nearby, ready now) at its bottom-left. `HomeMapReady` (pick a service, one tap to Request) floats above the tab bar
 * (AppScreen `bottomBar`). The copy stays
 * service-neutral: no store search, no delivery price, so it fits every service a rider does.
 */

/** Electric Blue at `alpha`, for the scrims. */
const blue = (alpha: number) => withAlpha(color.blue, alpha);

/** Clear band below the title block, where the map shows and can be moved. */
const WINDOW_HEIGHT = 300;

/** Zoom the Home map opens at, and returns to on recenter: a few blocks around the customer. */
const HOME_MAP_ZOOM = 15;

/**
 * Where the customer is, for the Home map: their phone's position if they already allowed location (never asks
 * here), else their saved pin, else the zone centre (`pickHomeMapCenter`). Re-read when Home opens again.
 */
export function useHomeMapCenter(place: CustomerAddress | null) {
  const [gps, setGps] = useState<LatLng | null>(null);
  const [gpsRead, setGpsRead] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void readGrantedPosition().then((pos) => {
        if (cancelled) return;
        setGps(pos ? { lng: pos.lng, lat: pos.lat } : null);
        setGpsRead(true);
      });
      return () => {
        cancelled = true;
      };
    }, []),
  );
  const picked = pickHomeMapCenter({ gps, placePin: place?.location ?? null });
  return { ...picked, ready: gpsRead };
}

/** Bump to bring the map back to the customer (the recenter button). */
export function useHomeMapRecenter() {
  const [recenter, setRecenter] = useState(0);
  return { recenter, bump: () => setRecenter((n) => n + 1) };
}

export type HomeMapCenter = ReturnType<typeof useHomeMapCenter>;

export function HomeMapLayer({
  place,
  me,
  summary,
  recenter,
}: {
  place: CustomerAddress | null;
  /** Where the customer is (`useHomeMapCenter`), shared with the riders query. */
  me: HomeMapCenter;
  summary: NearbyRiderSummary | null;
  /** Bump to fly back to the customer after they moved the map. */
  recenter: number;
}) {
  const insets = useSafeAreaInsets();
  const map = useRef<NorteMapHandle>(null);

  // The customer is the centre: a "you are here" pin, riders around it. No fitting to the riders.
  const pins = useMemo<MapPin[]>(() => {
    const riders: MapPin[] = (summary?.pins ?? []).map((p) => ({
      id: p.id,
      kind: "rider",
      lng: p.lng,
      lat: p.lat,
      label: String(p.riders),
    }));
    return me.source === "zone"
      ? riders
      : [{ id: "me", kind: "dropoff", lng: me.center.lng, lat: me.center.lat }, ...riders];
  }, [summary, me.source, me.center.lng, me.center.lat]);

  // The phone's position can arrive after the map opened: move there once, then on every recenter tap.
  const centerKey = `${me.center.lng.toFixed(5)},${me.center.lat.toFixed(5)}`;
  useEffect(() => {
    map.current?.flyTo(me.center, HOME_MAP_ZOOM);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerKey, recenter]);

  // The logo row covers the top of the map: centre in the clear part below it.
  const viewPadding = useMemo(() => ({ top: insets.top + 64, right: 0, bottom: 0, left: 0 }), [insets.top]);

  // One finger moves the map; while a finger is on it the page doesn't scroll (the drag is for the map).
  const lockScroll = useScrollLock();
  useEffect(() => () => lockScroll(false), [lockScroll]);

  // Scrolled: the map turns solid blue, so the pinned logo row is a clean bar and not a slice of map.
  const collapse = useHeaderCollapse();
  const cover = collapse
    ? { opacity: collapse.interpolate({ inputRange: [140, 280], outputRange: [0, 1], extrapolate: "clamp" as const }) }
    : styles.coverOpen;

  return (
    <View
      style={styles.layer}
      importantForAccessibility="no-hide-descendants"
      onTouchStart={() => lockScroll(true)}
      onTouchEnd={() => lockScroll(false)}
      onTouchCancel={() => lockScroll(false)}
    >
      {/* Remount when the place changes; until the phone's position is read, wait so the map opens on the customer. */}
      {me.ready ? (
        <NorteMap
          ref={map}
          key={`home-${place?.id ?? "bogo"}`}
          initialCenter={me.center}
          initialZoom={HOME_MAP_ZOOM}
          viewPadding={viewPadding}
          interactive
          pins={pins}
          style={styles.fill}
        />
      ) : null}
      <View pointerEvents="none" style={[styles.scrimTop, { height: insets.top + 100 }]} />
      <View pointerEvents="none" style={styles.scrimBottom} />
      <Animated.View pointerEvents="none" style={[styles.cover, cover]} />
    </View>
  );
}

/** Riders around the customer right now: a pulsing live dot, the count, and "ready now". Bottom-left of the map. */
export function HomeMapLive({ summary, error }: { summary: NearbyRiderSummary | null; error: boolean }) {
  const total = summary?.total ?? 0;
  const live = total > 0;
  const status = summary ? summary.label : error ? "Couldn't load riders" : "Finding riders…";
  const pulse = useRef(new Animated.Value(0)).current;
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!live || reduce) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: LOOP_NATIVE_DRIVER }),
    );
    loop.start();
    return () => loop.stop();
  }, [live, reduce, pulse]);

  return (
    <View
      style={styles.live}
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={live ? `${status}, ready now` : status}
    >
      <View style={[styles.liveIcon, !live && styles.liveIconIdle]}>
        <Icon name="bicycle" size={16} color={color.white} />
        <View style={styles.liveDotWrap}>
          {live ? (
            <Animated.View
              style={[
                styles.liveRing,
                {
                  opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
                  transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }) }],
                },
              ]}
            />
          ) : null}
          <View style={[styles.liveDot, live ? styles.liveDotOn : styles.liveDotOff]} />
        </View>
      </View>
      <View>
        <Crossfade id={summary ? String(total) : status}>
          <Text style={styles.liveCount} maxFontSizeMultiplier={1.2}>
            {summary ? (live ? `${total} rider${total === 1 ? "" : "s"} nearby` : "No riders nearby") : status}
          </Text>
        </Crossfade>
        <Text style={[styles.liveSub, live && styles.liveSubOn]} maxFontSizeMultiplier={1.2}>
          {live ? "Ready now" : summary ? "Check back soon" : error ? "Trying again soon" : "Looking around you"}
        </Text>
      </View>
    </View>
  );
}

/**
 * Clear band where the map shows through and can be moved; holds the live indicator at its bottom-left. Fades out
 * before it reaches the pinned logo row, so nothing slides under it.
 */
export function HomeMapWindow({ children }: { children?: React.ReactNode }) {
  const collapse = useHeaderCollapse();
  const fade = collapse
    ? { opacity: collapse.interpolate({ inputRange: [120, 220], outputRange: [1, 0], extrapolate: "clamp" as const }) }
    : null;
  return (
    <View style={styles.window} pointerEvents="box-none">
      <Animated.View style={[styles.livePlace, fade]} pointerEvents="box-none">
        {children}
      </Animated.View>
    </View>
  );
}

/** Brings the map back to the customer. Sits on the logo row beside the place button. */
export function HomeMapRecenter({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Show riders near me"
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.recenter, pressed && styles.pressed]}
    >
      <Icon name="locate" size={20} color={color.graphite} />
    </Pressable>
  );
}

type HomeService = {
  key: string;
  label: string;
  hint: string;
  icon: React.ComponentProps<typeof Icon>["name"];
  /** null: not offered yet (shown as "Soon"). */
  kind: RequestKind | null;
};

/** Services a customer can book from Home. Rides (Sakay) are Phase 2 (docs/MODULES.md), so shown but not bookable. */
const HOME_SERVICES: HomeService[] = [
  { key: "pabili", label: "Shop", hint: "Buy for me", icon: "basket", kind: RequestKind.Pabili },
  { key: "padeliver", label: "Delivery", hint: "Send a package", icon: "cube", kind: RequestKind.Padeliver },
  { key: "ride", label: "Ride", hint: "Soon", icon: "car-sport", kind: null },
];

/**
 * "Riders ready now · Book", floating above the tab bar. Book opens the service choice in place (Pabili,
 * Padeliver, Ride soon); one more tap opens Request on that service.
 */
export function HomeMapReady({
  summary,
  onBook,
}: {
  summary: NearbyRiderSummary | null;
  onBook: (kind: RequestKind) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const live = (summary?.total ?? 0) > 0;
  const title = choosing
    ? "What do you need?"
    : live
      ? "Riders ready now"
      : summary
        ? "Riders are offline"
        : "Checking riders";
  const hint = choosing
    ? "Pick a service to start."
    : live
      ? "One near you can head out right away."
      : summary
        ? "Riders come online through the day."
        : "Looking around your place…";
  return (
    // A capsule while closed; softer corners once it opens to list the services.
    <View style={[styles.ready, choosing ? styles.readyOpen : styles.readyClosed]}>
      {choosing ? (
        <View style={styles.services}>
          {HOME_SERVICES.map((svc) => {
            const soon = svc.kind === null;
            return (
              <Pressable
                key={svc.key}
                accessibilityRole="button"
                accessibilityLabel={soon ? `${svc.label}, coming soon` : `Book ${svc.label}: ${svc.hint}`}
                accessibilityState={{ disabled: soon }}
                disabled={soon}
                onPress={() => {
                  if (!svc.kind) return;
                  setChoosing(false);
                  onBook(svc.kind);
                }}
                style={({ pressed }) => [styles.service, soon && styles.serviceSoon, pressed && styles.pressed]}
              >
                <View style={[styles.serviceIcon, soon && styles.serviceIconSoon]}>
                  <Icon name={svc.icon} size={20} color={soon ? color.textMuted : color.white} />
                </View>
                <Text
                  style={[styles.serviceLabel, soon && styles.serviceLabelSoon]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                >
                  {svc.label}
                </Text>
                <Text style={styles.serviceHint} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                  {svc.hint}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <View style={styles.readyRow}>
        <View style={styles.readyIcon}>
          <Icon name="flash" size={18} color={color.white} />
        </View>
        <View style={styles.readyText}>
          <Text style={styles.readyTitle} numberOfLines={2} maxFontSizeMultiplier={1.2}>
            {title}
          </Text>
          <Text style={styles.readyHint} numberOfLines={2} maxFontSizeMultiplier={1.2}>
            {hint}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={choosing ? "Close services" : "Book a rider"}
          accessibilityState={{ expanded: choosing }}
          onPress={() => setChoosing((v) => !v)}
          hitSlop={6}
          style={({ pressed }) => [styles.book, choosing && styles.bookClose, pressed && styles.pressed]}
        >
          {choosing ? (
            <Icon name="close" size={18} color={color.graphite} />
          ) : (
            <>
              <Text style={styles.bookText} maxFontSizeMultiplier={1.2}>
                Book
              </Text>
              <Icon name="arrow-forward" size={16} color={color.graphite} />
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const fill = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

const styles = StyleSheet.create({
  layer: {
    ...fill,
    backgroundColor: color.lavender,
  },
  fill: {
    ...fill,
  },
  cover: {
    ...fill,
    backgroundColor: color.blue,
  },
  coverOpen: {
    opacity: 0,
  },
  scrimTop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundImage: `linear-gradient(180deg, ${blue(0.92)} 0%, ${blue(0.7)} 55%, ${blue(0)} 100%)`,
  },
  scrimBottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 90,
    backgroundImage: `linear-gradient(0deg, ${blue(1)} 0%, ${blue(0.4)} 60%, ${blue(0)} 100%)`,
  },
  live: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingLeft: 5,
    paddingRight: space.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: color.white,
    boxShadow: edge,
  },
  liveIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.graphite,
  },
  liveIconIdle: {
    backgroundColor: color.textMuted,
  },
  liveDotWrap: {
    position: "absolute",
    right: -1,
    top: -1,
    width: 11,
    height: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  liveRing: {
    position: "absolute",
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: color.success,
  },
  liveDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: color.white,
  },
  liveDotOn: {
    backgroundColor: color.success,
  },
  liveDotOff: {
    backgroundColor: color.textSubtle,
  },
  liveCount: {
    ...type.caption,
    fontFamily: font.extrabold,
    lineHeight: 16, // the live pill's fixed height
    color: color.graphite,
  },
  liveSub: {
    fontFamily: font.semibold,
    fontSize: 11,
    lineHeight: 14,
    color: color.textMuted,
  },
  liveSubOn: {
    color: color.success,
  },
  window: {
    height: WINDOW_HEIGHT,
  },
  livePlace: {
    // Out of the header's padding, near the map's bottom-left corner; absolute so the header keeps its height.
    position: "absolute",
    left: -(space.xl - space.md),
    bottom: -(space.xxl - space.md),
  },
  recenter: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginLeft: space.xs,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.white,
    boxShadow: edge,
  },
  ready: {
    gap: space.md,
    padding: space.md,
    // Clear of the round Services button that rises out of the tab bar.
    marginBottom: space.xl,
    backgroundColor: color.white,
    boxShadow: edge,
  },
  readyClosed: {
    borderRadius: radius.pill,
    paddingLeft: space.md,
  },
  readyOpen: {
    borderRadius: radius.xl,
  },
  readyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  readyIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.blue,
  },
  readyText: {
    flex: 1,
    gap: 2,
  },
  readyTitle: {
    ...type.body,
    fontFamily: font.extrabold,
    letterSpacing: -0.3,
    color: color.graphite,
  },
  readyHint: {
    ...type.caption,
    color: color.textMuted,
  },
  book: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
    minHeight: 44,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    // Coral like the app's other main actions, graphite text (white on coral is below AA).
    backgroundColor: color.coral,
  },
  bookClose: {
    width: 44,
    paddingHorizontal: 0,
    backgroundColor: color.lavender,
  },
  bookText: {
    ...type.label,
    color: color.graphite,
  },
  services: {
    flexDirection: "row",
    gap: space.sm,
  },
  service: {
    flex: 1,
    alignItems: "center",
    gap: 2,
    paddingVertical: space.sm + 2,
    borderRadius: radius.md,
    backgroundColor: color.lavender,
  },
  serviceSoon: {
    opacity: 0.7,
  },
  serviceIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
    backgroundColor: color.blue,
  },
  serviceIconSoon: {
    backgroundColor: color.white,
  },
  serviceLabel: {
    ...type.caption,
    fontFamily: font.extrabold,
    lineHeight: 16, // fixed service tile height
    color: color.graphite,
  },
  serviceLabelSoon: {
    color: color.textMuted,
  },
  serviceHint: {
    fontFamily: font.semibold,
    fontSize: 11,
    lineHeight: 14,
    color: color.textMuted,
  },
  pressed: {
    opacity: 0.85,
  },
});
