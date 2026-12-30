import type React from "react";
import { PHASE1_BOGO, type LatLng } from "@norte/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NorteArt, type ArtName } from "@/components/art";
import { Icon, color, edge, font, radius, space, type, withAlpha, type IconName } from "@/components/kit";
import { useHeaderCollapse } from "@/components/kit/AppScreen";
import { LOOP_NATIVE_DRIVER, usePressDepth, useReducedMotion } from "@/components/kit/motion";
import { NorteMap } from "@/features/map/NorteMap";
import type { MapPin } from "@/features/map/map-html";
import { readGrantedPosition } from "@/lib/rider-location";

/**
 * Rider Home as a map (the pattern of ride and delivery driver apps): the rider's area fills the blue header
 * (AppHeader `background`), today's figures sit in a pill at the top, and the one thing to do now is a big round
 * button in the middle of the map, in thumb reach. Jobs, notices and today's details follow below the map.
 */

/** Clear band of the header where the map shows, holding the pill and the round button. */
const WINDOW_HEIGHT = 360;
const MAP_ZOOM = 15;
const GO_SIZE = 132;
/** The pigeon in the waiting disc, just inside its edge. */
const ART_SIZE = 104;
/** The "GO" in the round button: a glyph sized to its 132 pt disc, above the type ramp's largest step (display 30). */
const GO_TEXT = { fontSize: 40, lineHeight: 44 };

/** Where the rider is: the phone's position if location is already allowed (never asks here), else the zone centre. */
export function useRiderMapCenter(): { center: LatLng; known: boolean; ready: boolean } {
  const [gps, setGps] = useState<LatLng | null>(null);
  const [ready, setReady] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      void readGrantedPosition().then((pos) => {
        if (cancelled) return;
        setGps(pos ? { lng: pos.lng, lat: pos.lat } : null);
        setReady(true);
      });
      return () => {
        cancelled = true;
      };
    }, []),
  );
  return { center: gps ?? PHASE1_BOGO.mapCenter, known: gps != null, ready };
}

/** The map behind the whole header: the rider's spot, blue scrims so the white header text stays readable. */
export function RiderMapLayer({
  center,
  known,
  ready,
  compact = false,
}: ReturnType<typeof useRiderMapCenter> & {
  /** Same as the window's `compact`: less height to scroll away, so the map turns blue sooner. */
  compact?: boolean;
}) {
  const insets = useSafeAreaInsets();
  // Scrolled: solid blue behind the pinned logo row, not a slice of map (as on customer Home).
  const collapse = useHeaderCollapse();
  const cover = collapse
    ? {
        opacity: collapse.interpolate({
          inputRange: compact ? [10, 70] : [140, 280],
          outputRange: [0, 1],
          extrapolate: "clamp" as const,
        }),
      }
    : styles.coverOpen;
  const pins = useMemo<MapPin[]>(
    () => (known ? [{ id: "me", kind: "rider", lng: center.lng, lat: center.lat }] : []),
    [known, center.lng, center.lat],
  );
  return (
    <View style={styles.layer} importantForAccessibility="no-hide-descendants">
      {ready ? (
        <NorteMap
          key={known ? "me" : "zone"}
          initialCenter={center}
          initialZoom={MAP_ZOOM}
          interactive={false}
          quiet
          pins={pins}
          style={styles.fill}
        />
      ) : null}
      <View pointerEvents="none" style={[styles.scrimTop, { height: insets.top + 120 }]} />
      <View pointerEvents="none" style={styles.scrimBottom} />
      <Animated.View pointerEvents="none" style={[styles.cover, cover]} />
    </View>
  );
}

/**
 * Clear band over the map: the pill at the top, the round button in the middle, centred across the width. Fades out
 * as the header collapses on scroll, so nothing slides under the pinned logo row.
 */
export function RiderMapWindow({
  pill,
  compact = false,
  children,
}: {
  pill?: React.ReactNode;
  /** Only as tall as the pill, so what is under the map needs less scrolling. */
  compact?: boolean;
  children?: React.ReactNode;
}) {
  const collapse = useHeaderCollapse();
  const fade = collapse
    ? { opacity: collapse.interpolate({ inputRange: [0, 80], outputRange: [1, 0], extrapolate: "clamp" as const }) }
    : null;
  return (
    <Animated.View style={[styles.window, compact && styles.windowCompact, fade]} pointerEvents="box-none">
      <View style={styles.pillRow} pointerEvents="box-none">
        {pill}
      </View>
      <View style={styles.center} pointerEvents="box-none">
        {children}
      </View>
    </Animated.View>
  );
}

/** "Today ₱245 · 4 jobs", centred at the top of the map. */
export function TodayPill({ earned, jobs }: { earned: string; jobs: string }) {
  return (
    <View style={styles.pill} accessible accessibilityLabel={`Today: earned ${earned}, ${jobs} jobs done`}>
      <Icon name="wallet-outline" size={16} color={color.blue} />
      <Text style={styles.pillLabel}>Today</Text>
      <Text style={styles.pillValue}>{earned}</Text>
      <View style={styles.pillDot} />
      <Text style={styles.pillValue}>{jobs}</Text>
      <Text style={styles.pillLabel}>{jobs === "1" ? "job" : "jobs"}</Text>
    </View>
  );
}

/**
 * The round button in the middle of the map: "GO" to go online, or the fix for what stops it. Coral, the screen's
 * one main action; the caption under it says what it does.
 */
export function GoButton({
  label,
  caption,
  icon,
  busy,
  onPress,
}: {
  /** Big word in the circle, e.g. "GO". Ignored when `icon` is set. */
  label?: string;
  caption: string;
  icon?: IconName;
  busy?: boolean;
  onPress: () => void;
}) {
  const press = usePressDepth({ sink: 0.94 });
  return (
    <View style={styles.go}>
      <Animated.View style={press.style}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={caption}
          accessibilityState={{ busy: !!busy, disabled: !!busy }}
          disabled={busy}
          onPress={onPress}
          onPressIn={press.onPressIn}
          onPressOut={press.onPressOut}
          style={styles.goRing}
        >
          <View style={styles.goDisc}>
            {busy ? (
              <ActivityIndicator color={color.graphite} />
            ) : icon ? (
              <Icon name={icon} size={40} color={color.graphite} />
            ) : (
              <Text style={styles.goText}>{label}</Text>
            )}
          </View>
        </Pressable>
      </Animated.View>
      <Text style={styles.caption}>{caption}</Text>
    </View>
  );
}

/**
 * Where the button was when there is nothing to tap: a ring with what is happening under it. Pulses while waiting;
 * still (`pulse={false}`) for a settled state such as being on a job.
 */
export function WaitingRing({
  title,
  body,
  icon = "radio-outline",
  art,
  pulse: pulsing = true,
}: {
  title: string;
  body?: string;
  icon?: IconName;
  /** A pigeon drawing in the disc, in place of the icon. */
  art?: ArtName;
  pulse?: boolean;
}) {
  const reduce = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce || !pulsing) return;
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: LOOP_NATIVE_DRIVER }),
    );
    loop.start();
    return () => loop.stop();
  }, [reduce, pulsing, pulse]);
  return (
    <View style={styles.go} accessible accessibilityLiveRegion="polite" accessibilityLabel={body ? `${title}. ${body}` : title}>
      <View style={styles.waitWrap}>
        {pulsing ? (
        <Animated.View
          style={[
            styles.waitPulse,
            {
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] }) }],
            },
          ]}
        />
        ) : null}
        <View style={styles.waitDisc}>
          {art ? (
            <NorteArt name={art} size={ART_SIZE} label="" />
          ) : (
            <Icon name={icon} size={40} color={color.blue} />
          )}
        </View>
      </View>
      <Text style={styles.caption}>{title}</Text>
      {body ? <Text style={styles.body}>{body}</Text> : null}
    </View>
  );
}

const fill = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

const blue = (alpha: number) => withAlpha(color.blue, alpha);

const styles = StyleSheet.create({
  layer: { ...fill, backgroundColor: color.lavender },
  fill: { ...fill },
  cover: { ...fill, backgroundColor: color.blue },
  coverOpen: { opacity: 0 },
  scrimTop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundImage: `linear-gradient(180deg, ${blue(0.92)} 0%, ${blue(0.6)} 55%, ${blue(0)} 100%)`,
  },
  scrimBottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 160,
    backgroundImage: `linear-gradient(0deg, ${blue(0.9)} 0%, ${blue(0.55)} 55%, ${blue(0)} 100%)`,
  },
  window: {
    height: WINDOW_HEIGHT,
    justifyContent: "space-between",
  },
  windowCompact: {
    height: "auto",
  },
  pillRow: {
    alignItems: "center",
  },
  center: {
    alignItems: "center",
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    minHeight: 40,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: color.card,
    boxShadow: edge,
  },
  pillLabel: { ...type.caption, color: color.textMuted },
  pillValue: { ...type.label, fontFamily: font.extrabold, color: color.text },
  pillDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginHorizontal: space.xs,
    backgroundColor: color.border,
  },
  go: {
    alignItems: "center",
    gap: space.sm,
  },
  goRing: {
    width: GO_SIZE + space.lg,
    height: GO_SIZE + space.lg,
    borderRadius: (GO_SIZE + space.lg) / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: blue(0.35),
    borderWidth: 2,
    borderColor: withAlpha(color.white, 0.55),
  },
  goDisc: {
    width: GO_SIZE,
    height: GO_SIZE,
    borderRadius: GO_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coral,
  },
  goText: {
    ...type.display,
    ...GO_TEXT,
    color: color.graphite,
  },
  caption: {
    ...type.section,
    color: color.white,
    textAlign: "center",
  },
  body: {
    ...type.caption,
    color: color.white,
    textAlign: "center",
    maxWidth: 300,
  },
  waitWrap: {
    width: GO_SIZE + space.lg,
    height: GO_SIZE + space.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  waitPulse: {
    position: "absolute",
    width: GO_SIZE,
    height: GO_SIZE,
    borderRadius: GO_SIZE / 2,
    borderWidth: 3,
    borderColor: color.white,
  },
  waitDisc: {
    width: GO_SIZE - space.xl,
    height: GO_SIZE - space.xl,
    borderRadius: (GO_SIZE - space.xl) / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.card,
    boxShadow: edge,
  },
});
