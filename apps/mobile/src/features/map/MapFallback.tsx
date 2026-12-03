import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { EmptyState, KitButton, color } from "@/components/kit";

/** Shown when the map page or its tiles cannot load (offline, blocked CDN). */
export function MapFallback({ style, onRetry }: { style?: StyleProp<ViewStyle>; onRetry: () => void }) {
  return (
    <View style={[styles.box, style]}>
      <EmptyState
        icon="map-outline"
        title="Map didn't load"
        body="Check your connection and try again."
        action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={onRetry} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center", backgroundColor: color.lavenderSoft },
});
