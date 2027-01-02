import { PHASE1_BOGO, type LatLng } from "@norte/shared";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Icon, KitButton, Notice, color, radius, space, type } from "@/components/kit";
import { readRiderGps } from "@/lib/rider-location";

import type { MapPinKind } from "./map-html";
import { NorteMap, type NorteMapHandle } from "./NorteMap";
import { PIN_COLORS } from "./pin-colors";
import { useAppLockStatus } from "@/lib/app-lock-context";

type PinPickerModalProps = {
  visible: boolean;
  kind: Exclude<MapPinKind, "rider">;
  title: string;
  /** Where the map opens: the current pin, else the zone centre. */
  initial: LatLng | null;
  onConfirm: (point: LatLng) => void;
  onClose: () => void;
};

const PIN_SIZE = 44;

/**
 * Full-screen map with a fixed pin in the middle: the customer moves the map
 * under the pin, then confirms. The server checks the pin is inside the zone.
 */
export function PinPickerModal({ visible, kind, title, initial, onConfirm, onClose }: PinPickerModalProps) {
  const map = useRef<NorteMapHandle>(null);
  // Native modals sit above the app lock (F1.12): hide them while it shows; they come back on unlock.
  const locked = useAppLockStatus() === "locked";
  const start = initial ?? PHASE1_BOGO.mapCenter;
  const [center, setCenter] = useState<LatLng>(start);
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setCenter(initial ?? PHASE1_BOGO.mapCenter);
      setGpsError(null);
    }
  }, [visible, initial]);

  async function centerOnMe() {
    setLocating(true);
    setGpsError(null);
    const gps = await readRiderGps();
    setLocating(false);
    if (!gps.coords) {
      setGpsError(gps.error ?? "Couldn't read your location. Move the map instead.");
      return;
    }
    map.current?.flyTo({ lng: gps.coords.lng, lat: gps.coords.lat }, 17);
  }

  return (
    <Modal visible={visible && !locked} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
        <View style={styles.top}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close map"
            hitSlop={12}
            style={styles.close}
          >
            <Icon name="close" size={24} color={color.text} />
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
        </View>

        <View style={styles.mapArea}>
          {visible ? (
            <NorteMap
              ref={map}
              initialCenter={start}
              initialZoom={initial ? 17 : PHASE1_BOGO.mapZoom}
              onCenterChange={setCenter}
              style={StyleSheet.absoluteFill}
              accessibilityLabel="Map. Move it to place the pin."
            />
          ) : null}
          {/* The pin's tip sits on the map centre. */}
          <View pointerEvents="none" style={styles.pinWrap}>
            <Icon name="location" size={PIN_SIZE} color={PIN_COLORS[kind]} />
          </View>
        </View>

        <View style={styles.sheet}>
          <Text style={styles.hint}>Move the map so the pin is on the exact spot.</Text>
          {gpsError ? <Notice>{gpsError}</Notice> : null}
          <KitButton
            variant="outline"
            icon="locate"
            label="Use my location"
            loading={locating}
            onPress={() => void centerOnMe()}
          />
          <KitButton variant="accent" label="Confirm pin" icon="checkmark" onPress={() => onConfirm(center)} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.white },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  close: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.lavenderSoft,
  },
  title: { ...type.section, color: color.text, flex: 1 },
  mapArea: { flex: 1 },
  pinWrap: {
    position: "absolute",
    left: "50%",
    top: "50%",
    marginLeft: -PIN_SIZE / 2,
    marginTop: -PIN_SIZE,
  },
  sheet: {
    gap: space.md,
    padding: space.xl,
    backgroundColor: color.white,
  },
  hint: { ...type.body, color: color.textMuted },
});
