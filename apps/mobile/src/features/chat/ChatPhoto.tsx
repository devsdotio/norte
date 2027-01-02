import { useEffect, useState } from "react";
import { Animated, Image, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FadeImage, Icon, TOUCH, color, radius, space, type } from "@/components/kit";
import { useAppLockStatus } from "@/lib/app-lock-context";
import { chatPhotoUrl } from "@/lib/errand-chat";

import { usePulse } from "./chat-motion";

const SIZE = 200;

/** A photo in a message: a thumbnail that opens full screen. `uri` is the copy on this phone, before it is sent. */
export function ChatPhoto({ path, uri }: { path?: string; uri?: string }) {
  const insets = useSafeAreaInsets();
  const [url, setUrl] = useState<string | null>(uri ?? null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const pulse = usePulse(!failed && !url);
  // Native modals sit above the app lock (F1.12): hide the photo while it shows.
  const locked = useAppLockStatus() === "locked";

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    void chatPhotoUrl(path).then((result) => {
      if (cancelled) return;
      if (result.url) setUrl(result.url);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [path, attempt]);

  if (failed || !url) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={failed ? "Photo didn't load. Try again" : "Loading photo"}
        disabled={!failed}
        onPress={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
        style={[styles.photo, styles.placeholder]}
      >
        {failed ? null : <Animated.View style={[StyleSheet.absoluteFill, styles.shimmer, { opacity: pulse }]} />}
        <Icon name={failed ? "refresh" : "image-outline"} size={24} color={color.textMuted} />
        {failed ? <Text style={styles.placeholderText}>Tap to load the photo</Text> : null}
      </Pressable>
    );
  }

  return (
    <>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel="Photo. Open full screen" onPress={() => setOpen(true)}>
        <FadeImage source={{ uri: url }} style={styles.photo} resizeMode="cover" onError={() => setFailed(true)} />
      </Pressable>
      <Modal visible={open && !locked} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setOpen(false)}>
        <View style={styles.viewer}>
          <Image source={{ uri: url }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel="Photo" />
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
    </>
  );
}

const styles = StyleSheet.create({
  photo: {
    width: SIZE,
    height: SIZE,
    borderRadius: radius.sm,
    backgroundColor: color.muted,
  },
  placeholder: {
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
  },
  shimmer: {
    backgroundColor: color.border,
  },
  placeholderText: {
    ...type.caption,
    color: color.textMuted,
  },
  viewer: {
    flex: 1,
    backgroundColor: color.graphite,
  },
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
