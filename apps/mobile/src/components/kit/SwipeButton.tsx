import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Animated, PanResponder, Platform, StyleSheet, Text, View } from "react-native";

import { Icon } from "./Icon";
import { useReducedMotion } from "./motion";
import { color, depth, font, radius, sheen, space, type } from "./theme";

type SwipeButtonProps = {
  label: string;
  onConfirm: () => void;
  disabled?: boolean;
  /** Saving: the track shows a spinner and can't be swiped. */
  loading?: boolean;
  loadingLabel?: string;
  /** coral = the stage's one action; graphite = a second-rank swipe (e.g. ask the customer). */
  tone?: "coral" | "graphite";
  testID?: string;
};

const KNOB = 52;
const PAD = 4;
/** How far, as a share of the track, the knob must travel to confirm. */
export const SWIPE_CONFIRM_SHARE = 0.85;
const nativeDriver = Platform.OS !== "web";

type Live = { max: number; inactive: boolean; onConfirm: () => void; reduce: boolean };

/** The drag: follows the finger, confirms past SWIPE_CONFIRM_SHARE, and springs back. Reads `live` only in its handlers. */
function swipeResponder(x: Animated.Value, live: Live) {
  const back = () => {
    if (live.reduce) x.setValue(0);
    else Animated.spring(x, { toValue: 0, useNativeDriver: nativeDriver, damping: 18, stiffness: 240 }).start();
  };
  return PanResponder.create({
    onStartShouldSetPanResponder: () => !live.inactive,
    onMoveShouldSetPanResponder: (_, g) => !live.inactive && Math.abs(g.dx) > Math.abs(g.dy),
    // Hold the gesture once it starts: a parent scroll view must not take it halfway.
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => x.setValue(Math.min(Math.max(g.dx, 0), live.max)),
    onPanResponderRelease: (_, g) => {
      if (live.max > 0 && g.dx >= live.max * SWIPE_CONFIRM_SHARE) live.onConfirm();
      back();
    },
    onPanResponderTerminate: back,
  });
}

/**
 * Swipe right to confirm: for an action that can't be taken back by a stray tap in a pocket or on a bumpy road
 * (submitting a receipt). Screen readers get a plain "activate" action, so the swipe never locks anyone out.
 */
export function SwipeButton({
  label,
  onConfirm,
  disabled,
  loading,
  loadingLabel = "Saving…",
  tone = "coral",
  testID,
}: SwipeButtonProps) {
  const reduce = useReducedMotion();
  const [width, setWidth] = useState(0);
  const [x] = useState(() => new Animated.Value(0));
  const max = Math.max(0, width - KNOB - PAD * 2);
  const inactive = !!(disabled || loading);
  // The responder is made once; it reads what changes through `live`, kept current after each render.
  const [live] = useState<Live>(() => ({ max, inactive, onConfirm, reduce }));
  useEffect(() => {
    Object.assign(live, { max, inactive, onConfirm, reduce });
  });

  const responder = useMemo(() => swipeResponder(x, live), [x, live]);

  // A new label (e.g. "Ask customer…") or a finished save starts from the left again.
  useEffect(() => {
    x.setValue(0);
  }, [label, loading, x]);

  const coral = tone === "coral";
  const fg = coral ? color.graphite : color.white;
  const fade = max > 0 ? x.interpolate({ inputRange: [0, max * 0.6], outputRange: [1, 0], extrapolate: "clamp" }) : 1;

  return (
    <View
      testID={testID}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.track, coral ? styles.coral : styles.graphite, inactive && styles.inactive]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Swipe right to confirm. With a screen reader, double-tap."
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      accessibilityActions={[{ name: "activate" }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "activate" && !inactive) onConfirm();
      }}
      {...responder.panHandlers}
    >
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={fg} />
          <Text style={[styles.label, { color: fg }]}>{loadingLabel}</Text>
        </View>
      ) : (
        <>
          <Animated.View style={[styles.center, { opacity: fade }]} pointerEvents="none">
            <Text style={[styles.label, { color: fg }]} numberOfLines={1}>
              {label}
            </Text>
          </Animated.View>
          <Animated.View
            pointerEvents="none"
            style={[styles.knob, { transform: [{ translateX: x }] }]}
          >
            <Icon name="chevron-forward" size={22} color={color.graphite} />
          </Animated.View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: KNOB + PAD * 2,
    borderRadius: radius.pill,
    justifyContent: "center",
    overflow: "hidden",
  },
  coral: {
    backgroundColor: color.coral,
    boxShadow: depth.buttonAccent,
    backgroundImage: sheen.coral,
  },
  graphite: {
    backgroundColor: color.graphite,
    boxShadow: depth.buttonPrimary,
    backgroundImage: sheen.dark,
  },
  inactive: {
    opacity: 0.4,
    boxShadow: depth.none,
  },
  center: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    // Clear of the knob, so a long label never runs under it.
    paddingLeft: KNOB + PAD * 2,
    paddingRight: space.lg,
  },
  label: {
    ...type.label,
    fontSize: 16,
    fontFamily: font.bold,
  },
  knob: {
    position: "absolute",
    left: PAD,
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.white,
    boxShadow: depth.buttonOutline,
  },
});
