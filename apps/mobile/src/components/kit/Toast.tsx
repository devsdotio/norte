import { useEffect } from "react";
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "./Icon";
import { FadeIn } from "./motion";
import { color, radius, space, type } from "./theme";

const TOAST_MS = 5_000;

/**
 * Short "it worked" message at the bottom of the screen; goes away by itself. Render it after <AppScreen>. Pass a new
 * object for each message, so the same words twice show twice. Failures never go here: they stay beside the action.
 */
export function Toast({ message, onHide }: { message: { text: string } | null; onHide: () => void }) {
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!message) return;
    // Android reads the live region below by itself.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message.text);
    const timer = setTimeout(onHide, TOAST_MS);
    return () => clearTimeout(timer);
  }, [message, onHide]);

  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.place, { bottom: insets.bottom + space.xl }]}
    >
      {message ? (
        <FadeIn>
          <View style={styles.toast}>
            <Icon name="checkmark-circle" size={20} color={color.coral} />
            <Text style={styles.text}>{message.text}</Text>
          </View>
        </FadeIn>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  place: {
    position: "absolute",
    left: space.xl,
    right: space.xl,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: color.graphite,
  },
  text: {
    ...type.label,
    flex: 1,
    color: color.white,
  },
});
