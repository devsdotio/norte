import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FadeImage, Icon, TOUCH, color, radius, space, type } from "@/components/kit";
import { useAppLockStatus } from "@/lib/app-lock-context";
import { fetchItemPhotos, itemPhotoUrl } from "@/lib/item-photos";

/* Photos of what to buy (F2.1): thumbnails that open full screen. Used by the customer's order and the rider's job. */

const SIZE = 72;

export type ThumbSource = { uri: string } | { path: string };

/** One thumbnail. A stored photo (`path`) loads a private link; a photo still on this phone shows its `uri`. */
export function ItemPhotoThumb({
  source,
  label,
  size = SIZE,
  uploading,
  failed,
  onRemove,
  onRetry,
}: {
  source: ThumbSource;
  label: string;
  size?: number;
  uploading?: boolean;
  failed?: boolean;
  onRemove?: () => void;
  onRetry?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const path = "path" in source ? source.path : null;
  const [url, setUrl] = useState<string | null>("uri" in source ? source.uri : null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  // Native modals sit above the app lock (F1.12): hide the photo while it shows.
  const locked = useAppLockStatus() === "locked";

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    void itemPhotoUrl(path).then((result) => {
      if (cancelled) return;
      if (result.url) setUrl(result.url);
      else setLoadFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [path, attempt]);

  const box = { width: size, height: size };
  return (
    <View style={box}>
      {loadFailed || !url ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={loadFailed ? `${label} didn't load. Try again` : `Loading ${label}`}
          disabled={!loadFailed}
          onPress={() => {
            setLoadFailed(false);
            setAttempt((n) => n + 1);
          }}
          style={[styles.thumb, box, styles.center]}
        >
          <Icon name={loadFailed ? "refresh" : "image-outline"} size={20} color={color.textMuted} />
        </Pressable>
      ) : (
        <Pressable accessibilityRole="imagebutton" accessibilityLabel={`${label}. Open full screen`} onPress={() => setOpen(true)}>
          <FadeImage source={{ uri: url }} style={[styles.thumb, box]} resizeMode="cover" onError={() => setLoadFailed(true)} />
        </Pressable>
      )}

      {uploading ? (
        <View style={[styles.overlay, styles.center]} pointerEvents="none" accessibilityLabel="Uploading">
          <ActivityIndicator color={color.white} />
        </View>
      ) : null}
      {failed ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label} didn't upload. Try again`}
          onPress={onRetry}
          style={[styles.overlay, styles.center]}
        >
          <Icon name="refresh" size={20} color={color.white} />
          <Text style={styles.overlayText}>Retry</Text>
        </Pressable>
      ) : null}
      {onRemove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${label}`}
          onPress={onRemove}
          hitSlop={10}
          style={styles.remove}
        >
          <Icon name="close" size={14} color={color.white} />
        </Pressable>
      ) : null}

      {url ? (
        <Modal visible={open && !locked} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setOpen(false)}>
          <View style={styles.viewer}>
            <Image source={{ uri: url }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel={label} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close photo"
              onPress={() => setOpen(false)}
              style={[styles.close, { top: insets.top + space.md }]}
            >
              <Icon name="close" size={24} color={color.white} />
            </Pressable>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

/** The errand's photos for the rider (or the customer after ordering). Shows nothing when there are none. */
export function ErrandItemPhotos({ errandId, title = "Photos from the customer" }: { errandId: string; title?: string }) {
  const [paths, setPaths] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    void fetchItemPhotos(errandId).then((result) => {
      if (!cancelled) setPaths(result.paths ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [errandId]);
  if (paths.length === 0) return null;
  return (
    <View style={{ gap: space.xs }}>
      <Text style={styles.caption}>
        {title} · tap to enlarge
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {paths.map((path, i) => (
          <ItemPhotoThumb key={path} source={{ path }} label={`Item photo ${i + 1} of ${paths.length}`} />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: { borderRadius: radius.sm, backgroundColor: color.muted },
  center: { alignItems: "center", justifyContent: "center" },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.sm, backgroundColor: color.scrim, gap: 2 },
  overlayText: { ...type.caption, color: color.white },
  remove: {
    position: "absolute",
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.graphite,
  },
  row: { gap: space.sm, paddingTop: 6, paddingRight: 6 },
  caption: { ...type.caption, color: color.textMuted },
  viewer: { flex: 1, backgroundColor: color.graphite },
  close: {
    position: "absolute",
    right: space.lg,
    width: TOUCH,
    height: TOUCH,
    borderRadius: TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.graphiteRaised,
  },
});
