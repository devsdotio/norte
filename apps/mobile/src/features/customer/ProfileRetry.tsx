import { brandColors, graphiteColors } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { font, Icon } from "@/components/kit";
import { Button } from "@/components/ui";

/**
 * Shown when the customer's profile couldn't be read (F1.2): the app can't
 * tell whether the Name step is needed, so it asks to retry instead of
 * guessing.
 */
export function ProfileRetry({
  message,
  onRetry,
  onSignOut,
}: {
  message: string | null;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.page, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <View style={styles.body}>
        <Icon name="cloud-offline-outline" size={40} color={brandColors.sunsetCoral} />
        <Text accessibilityRole="header" style={styles.title}>
          We couldn&apos;t load your account
        </Text>
        <Text accessibilityLiveRegion="polite" style={styles.note}>
          {message ?? "Check your internet and try again."}
        </Text>
      </View>
      <View style={styles.actions}>
        <Button label="Try again" icon="refresh" onPress={onRetry} />
        <Button label="Sign out" variant="ghost" onPress={onSignOut} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    paddingHorizontal: 24,
    backgroundColor: brandColors.graphiteNavy,
    justifyContent: "space-between",
  },
  actions: {
    gap: 12,
  },
  body: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  title: {
    fontFamily: font.bold,
    fontSize: 22,
    lineHeight: 28,
    textAlign: "center",
    color: brandColors.white,
  },
  note: {
    fontFamily: font.regular,
    fontSize: 15,
    lineHeight: 21,
    textAlign: "center",
    color: graphiteColors.textMuted,
  },
});
