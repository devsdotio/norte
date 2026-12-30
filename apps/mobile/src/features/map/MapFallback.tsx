import { ActivityIndicator, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";

import { NorteArt } from "@/components/art";
import { EmptyState, KitButton, color, space, type } from "@/components/kit";

/** ms after the map page starts loading before the loading cover lifts anyway (a "drawn" that never comes). Same as the page's own load timeout. */
export const MAP_DRAWN_TIMEOUT_MS = 12000;

/** Covers the map until its tiles have drawn, so a half-loaded map never shows. */
export function MapLoading() {
  return (
    <View style={[StyleSheet.absoluteFill, styles.loading]} pointerEvents="none">
      <ActivityIndicator color={color.blue} />
      <Text style={styles.loadingText}>Loading map…</Text>
    </View>
  );
}

/** Shown when the map page or its tiles cannot load (offline, blocked CDN). */
/** Quiet reloads after a failed load before the fallback shows. */
export const MAP_AUTO_RETRIES = 2;
/** A `quiet` map (a backdrop) that failed tries again on its own after this long. */
export const MAP_QUIET_RETRY_MS = 20000;

export function MapFallback({ style, onRetry }: { style?: StyleProp<ViewStyle>; onRetry: () => void }) {
  return (
    <View style={[styles.box, style]}>
      <EmptyState
        icon="map-outline"
        art={<NorteArt name="offline" size={56} label="" />}
        title="Map didn't load"
        body="Check your connection and try again."
        action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={onRetry} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center", backgroundColor: color.lavenderSoft },
  loading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    backgroundColor: color.lavenderSoft,
  },
  loadingText: { ...type.caption, color: color.textMuted },
});
