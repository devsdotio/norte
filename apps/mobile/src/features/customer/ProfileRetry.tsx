import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NorteArt } from "@/components/art";
import { EmptyState, KitButton, color, space } from "@/components/kit";

/**
 * Shown when the customer's or rider's profile couldn't be read (F1.2): the app
 * can't tell whether the Name step is needed, so it asks to retry instead of
 * guessing. Built from the light kit, like the other error states.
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
    <View style={[styles.page, { paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.xxl }]}>
      <View style={styles.body} accessibilityLiveRegion="polite">
        <EmptyState
          icon="cloud-offline-outline"
          art={<NorteArt name="offline" size={160} label="" />}
          title="We couldn't load your account"
          body={message ?? "Check your internet and try again."}
        />
      </View>
      <View style={styles.actions}>
        <KitButton variant="accent" label="Try again" icon="refresh" onPress={onRetry} />
        <KitButton variant="quiet" label="Sign out" onPress={onSignOut} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    paddingHorizontal: space.xxl,
    backgroundColor: color.background,
    justifyContent: "space-between",
  },
  body: {
    flex: 1,
    justifyContent: "center",
  },
  actions: {
    gap: space.md,
  },
});
