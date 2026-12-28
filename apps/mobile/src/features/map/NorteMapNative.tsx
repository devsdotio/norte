import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE, type Region } from "react-native-maps";

import { brandColors, onBrandColor } from "@norte/shared";

import { MAP_DRAWN_TIMEOUT_MS, MapLoading } from "./MapFallback";
import type { MapPin } from "./map-html";
import { FIT_EDGE_PADDING, cleanPins, deltaToZoom, fitFor, regionAround } from "./native-map";
import type { NorteMapProps } from "./NorteMap";
import { PIN_COLORS } from "./pin-colors";

/** How long a badge marker keeps redrawing its view after it changes (react-native-maps snapshots it after that). */
const BADGE_REDRAW_MS = 600;

/**
 * Native map (amended ADR-035): Google's Maps SDK on Android, Apple Maps on iOS. Same props as the WebView map.
 * No map ID and no cloud styling, so Google map loads stay a no-cost SKU; markers move in place without a reload.
 */
export function NativeNorteMap(props: NorteMapProps) {
  const {
    initialCenter,
    initialZoom,
    interactive = true,
    fitPins = false,
    fitPadding,
    quiet = false,
    style,
    accessibilityLabel,
    viewPadding,
    onCenterChange,
    onPinPress,
    ref,
  } = props;
  const map = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  // False until the map has drawn: a cover hides the half-loaded map (lifted anyway after a timeout).
  const [drawn, setDrawn] = useState(false);
  const zoom = useRef(initialZoom ?? 15);
  const onCenter = useRef(onCenterChange);
  const onPin = useRef(onPinPress);
  useEffect(() => {
    onCenter.current = onCenterChange;
    onPin.current = onPinPress;
  });

  // Read once per mount, like the WebView's page.
  const [initialRegion] = useState(() => regionAround(initialCenter, initialZoom ?? 15));
  const [mapPadding] = useState(() => viewPadding);

  const pins = useMemo(() => cleanPins(props.pins), [props.pins]);

  useImperativeHandle(ref, () => ({
    flyTo: (point, z) => map.current?.animateToRegion(regionAround(point, z ?? zoom.current), 400),
  }));

  useEffect(() => {
    if (!ready || !fitPins) return;
    const fit = fitFor(pins, zoom.current);
    if (fit.kind === "center") map.current?.animateToRegion(fit.region, 0);
    else if (fit.kind === "bounds") {
      map.current?.fitToCoordinates(fit.coordinates, { edgePadding: fitPadding ?? FIT_EDGE_PADDING, animated: false });
    }
  }, [ready, pins, fitPins, fitPadding]);

  useEffect(() => {
    if (drawn) return;
    const t = setTimeout(() => setDrawn(true), MAP_DRAWN_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [drawn]);

  function onRegion(region: Region) {
    zoom.current = deltaToZoom(region.longitudeDelta);
    onCenter.current?.({ lng: region.longitude, lat: region.latitude });
  }

  function onMarker(pin: MapPin) {
    onPin.current?.(pin.id);
    // A rider-count badge zooms in on that area, like the WebView map.
    if (interactive && pin.label) {
      map.current?.animateToRegion(regionAround(pin, Math.min(zoom.current + 1.5, 17)), 450);
    }
  }

  return (
    <View style={[styles.box, style]} accessibilityLabel={accessibilityLabel}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        // Google on Android; iOS keeps Apple Maps (free, no key).
        provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
        initialRegion={initialRegion}
        mapPadding={mapPadding}
        scrollEnabled={interactive}
        zoomEnabled={interactive}
        rotateEnabled={false}
        pitchEnabled={false}
        // No Google "directions / open in Maps" buttons: riders use the free deep link (ADR-035).
        toolbarEnabled={false}
        showsCompass={false}
        showsMyLocationButton={false}
        moveOnMarkerPress={false}
        onMapReady={() => setReady(true)}
        onMapLoaded={() => setDrawn(true)}
        onRegionChangeComplete={onRegion}
      >
        {pins.map((pin) => (
          <PinMarker key={pin.id} pin={pin} onPress={onMarker} />
        ))}
      </MapView>
      {drawn || quiet ? null : <MapLoading />}
    </View>
  );
}

function PinMarker({ pin, onPress }: { pin: MapPin; onPress: (pin: MapPin) => void }) {
  const coordinate = { latitude: pin.lat, longitude: pin.lng };
  const press = () => onPress(pin);
  if (!pin.label) {
    return <Marker coordinate={coordinate} pinColor={PIN_COLORS[pin.kind]} tracksViewChanges={false} onPress={press} />;
  }
  return <BadgeMarker coordinate={coordinate} color={PIN_COLORS[pin.kind]} label={pin.label} onPress={press} />;
}

/** Rider marker with how many riders are around (approximate area, no ids). */
function BadgeMarker(props: {
  coordinate: { latitude: number; longitude: number };
  color: string;
  label: string;
  onPress: () => void;
}) {
  // Track view changes only briefly after the label changes, then let the map keep a snapshot (performance).
  const look = `${props.label}|${props.color}`;
  const [snapshotOf, setSnapshotOf] = useState<string | null>(null);
  const tracking = snapshotOf !== look;
  useEffect(() => {
    const t = setTimeout(() => setSnapshotOf(look), BADGE_REDRAW_MS);
    return () => clearTimeout(t);
  }, [look]);

  return (
    <Marker coordinate={props.coordinate} anchor={{ x: 0.5, y: 1 }} tracksViewChanges={tracking} onPress={props.onPress}>
      <View style={styles.badge}>
        <View style={[styles.tip, { backgroundColor: props.color }]} />
        <View style={[styles.disc, { backgroundColor: props.color }]}>
          <MaterialCommunityIcons name="motorbike" size={22} color={brandColors.white} />
        </View>
        <Text style={styles.count}>{props.label}</Text>
      </View>
    </Marker>
  );
}

const styles = StyleSheet.create({
  box: { overflow: "hidden" },
  badge: { width: 44, height: 50, alignItems: "center" },
  disc: {
    position: "absolute",
    top: 4,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 2.5,
    borderColor: brandColors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  tip: {
    position: "absolute",
    top: 33,
    width: 12,
    height: 12,
    transform: [{ rotate: "45deg" }],
    borderRightWidth: 2.5,
    borderBottomWidth: 2.5,
    borderColor: brandColors.white,
    borderBottomRightRadius: 3,
  },
  count: {
    position: "absolute",
    right: 0,
    top: 0,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    overflow: "hidden",
    backgroundColor: brandColors.sunsetCoral,
    color: onBrandColor.sunsetCoral,
    borderWidth: 2,
    borderColor: brandColors.white,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "800",
    textAlign: "center",
  },
});
