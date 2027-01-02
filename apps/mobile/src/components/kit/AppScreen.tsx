import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";

import { useHeldBySplash } from "../splash/useSplashCatch";
import { FadeIn, staggerDelay, useReducedMotion } from "./motion";
import { color, space } from "./theme";

type AppScreenProps = {
  /** Dark header block, usually <AppHeader>. Scrolls with a soft parallax. */
  header?: React.ReactNode;
  children: React.ReactNode;
  /**
   * Lower part of a split header, usually <HeaderStrip>. It scrolls with the
   * header until it reaches the status bar, then stays there. Turns off the
   * header parallax so the two parts stay joined.
   */
  stickyHeader?: React.ReactNode;
  /** Fills the status bar behind a pinned `stickyHeader`; match the strip. */
  stickyColor?: string;
  /** Floating action pinned to the bottom, usually <BottomBar>. */
  bottomBar?: React.ReactNode;
  /** A tab bar sits under this screen. It already covers the phone's bottom inset, so nothing here adds it again. */
  aboveTabBar?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  /**
   * Scrolls back to the top whenever this changes to a new truthy value (e.g.
   * a token set with each error), so a Notice at the top of the content is
   * seen after tapping the bottom action.
   */
  scrollToTopOn?: unknown;
  /**
   * Collapsing header: on scroll the header shrinks from the bottom until only this many points (below the status
   * bar inset) stay pinned at the top; the content slides under it. Parts of the header that should stay put while it
   * shrinks (the logo row, a background map) read `useHeaderCollapse()`. Turns off the parallax.
   */
  headerPinnedHeight?: number;
  /**
   * Pinned header: the header stays at the top. On scroll its lower part (stat tiles, notices) slides away under it
   * and a compact bar (Back, eyebrow, title) stays pinned; the content scrolls beneath and ends clear of the tab bar's
   * raised centre button. The pinned height comes from <AppHeader>, which measures its title row.
   */
  pinHeader?: boolean;
};

/** Extra room under the content when the header is pinned: the tab bar's centre button rises above the bar. */
const TAB_BAR_CLEARANCE = 48;

/**
 * How far a collapsing header has shrunk (0 → fully open). Parts that should stay fixed at the top while it shrinks
 * translate down by this. null when the screen's header does not collapse.
 */
const HeaderCollapseContext = createContext<Animated.AnimatedInterpolation<number> | null>(null);
export function useHeaderCollapse() {
  return useContext(HeaderCollapseContext);
}

/** Set by AppScreen with `pinHeader`: AppHeader reports how tall its compact bar is (points below the status bar). */
const HeaderPinContext = createContext<((height: number) => void) | null>(null);
export function useHeaderPin() {
  return useContext(HeaderPinContext);
}

/**
 * Stops the screen scrolling while true, e.g. while a finger is moving a map inside it, so the drag moves the map and
 * not the page. A no-op outside AppScreen.
 */
const ScrollLockContext = createContext<(locked: boolean) => void>(() => undefined);
export function useScrollLock() {
  return useContext(ScrollLockContext);
}

/** Only the sections visible on arrival animate; the rest are simply there. */
const ANIMATED_SECTIONS = 4;

/**
 * Light page: dark header on top (parallax), content sections that rise in
 * one after another, and an optional floating action.
 */
export function AppScreen({
  header,
  stickyHeader,
  stickyColor = color.graphite,
  children,
  bottomBar,
  aboveTabBar = false,
  refreshing,
  onRefresh,
  scrollToTopOn,
  headerPinnedHeight,
  pinHeader = false,
}: AppScreenProps) {
  const insets = useSafeAreaInsets();
  const bottomInset = aboveTabBar ? 0 : insets.bottom;
  const reduce = useReducedMotion();
  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<React.ElementRef<typeof Animated.ScrollView>>(null);
  const [scrollLocked, setScrollLockedState] = useState(false);
  const setScrollLocked = useMemo(
    () => (locked: boolean) => {
      // Native props first: it applies before the next render, so the very first move of a drag is not a scroll.
      (scrollRef.current as unknown as { setNativeProps?: (p: object) => void } | null)?.setNativeProps?.({
        scrollEnabled: !locked,
      });
      setScrollLockedState(locked);
    },
    [],
  );

  useEffect(() => {
    if (!scrollToTopOn) return;
    // Jump, not glide: when the content above has just collapsed, a scroll
    // event can be dropped (seen on web) and leave the header parallax at the
    // old offset, so the value is reset to match as well.
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    scrollY.setValue(0);
  }, [scrollToTopOn, scrollY]);

  const bodyRef = useRef<React.ComponentRef<typeof View>>(null);
  const bodyTop = useRef(0);
  const revealField = useCallback((field: FieldRef) => {
    if (!bodyRef.current) return;
    // Placed high enough to clear the keyboard and the bottom bar.
    field.measureLayout(bodyRef.current, (_x, y) => {
      scrollRef.current?.scrollTo({ y: Math.max(0, bodyTop.current + y - FIELD_TOP), animated: false });
    });
  }, []);

  // Where the strip sits in the content; it pins once scrolled up to the
  // status bar: translateY = max(0, scrollY - pinAt), all on the native driver.
  const [stickyTop, setStickyTop] = useState<number | null>(null);
  const pin = useMemo(() => {
    if (stickyTop == null) return null;
    const pinAt = Math.max(0, stickyTop - insets.top);
    return {
      strip: {
        transform: [
          {
            translateY: scrollY.interpolate({
              inputRange: [pinAt, pinAt + 1],
              outputRange: [0, 1],
              extrapolateLeft: "clamp" as const,
              extrapolateRight: "extend" as const,
            }),
          },
        ],
      },
      fill: {
        opacity: scrollY.interpolate({
          inputRange: [pinAt - 1, pinAt],
          outputRange: [0, 1],
          extrapolate: "clamp" as const,
        }),
      },
    };
  }, [stickyTop, insets.top, scrollY]);

  // Collapsing header: it scrolls up until only `headerPinnedHeight` (+ status bar) is left, then pins there.
  const [headerHeight, setHeaderHeight] = useState<number | null>(null);
  const [measuredPin, setMeasuredPin] = useState<number | null>(null);
  const pinnedHeight = headerPinnedHeight ?? (pinHeader ? measuredPin : null);
  const collapsing = (headerPinnedHeight != null || pinHeader) && !stickyHeader;
  const collapseRange =
    collapsing && headerHeight != null && pinnedHeight != null
      ? Math.max(0, headerHeight - (pinnedHeight + insets.top))
      : null;
  const collapse = useMemo(
    () =>
      collapseRange == null
        ? null
        : scrollY.interpolate({ inputRange: [0, collapseRange || 1], outputRange: [0, collapseRange], extrapolate: "clamp" }),
    [collapseRange, scrollY],
  );
  // A page that scrolls, but too little to close its header, would stop with an empty band of it left: add the rest.
  const [viewHeight, setViewHeight] = useState(0);
  const [bodyHeight, setBodyHeight] = useState(0);
  const paddingBottom = (bottomBar ? 112 : space.xxxl + (collapsing ? TAB_BAR_CLEARANCE : 0)) + bottomInset;
  const scrollRoom = (headerHeight ?? 0) + bodyHeight + paddingBottom - viewHeight;
  const closeRoom = collapseRange != null && scrollRoom > 0 ? Math.max(0, collapseRange - scrollRoom) : 0;
  const collapseStyle =
    collapseRange == null
      ? undefined
      : {
          transform: [
            {
              translateY: scrollY.interpolate({
                inputRange: [collapseRange, collapseRange + 1],
                outputRange: [0, 1],
                extrapolateLeft: "clamp" as const,
                extrapolateRight: "extend" as const,
              }),
            },
          ],
        };

  // Header lags the scroll slightly (~18%) so the content glides over it, and
  // stretches a touch when the page is pulled down.
  const headerStyle = reduce || stickyHeader || collapsing
    ? collapseStyle
    : {
        transform: [
          {
            translateY: scrollY.interpolate({
              inputRange: [-120, 0, 400],
              outputRange: [-60, 0, 70],
              extrapolateRight: "clamp" as const,
            }),
          },
        ],
        // A light fade on iOS only. On Android a fading view is re-drawn off
        // screen every frame, which is what dropped frames on scroll.
        ...(Platform.OS === "ios"
          ? {
              opacity: scrollY.interpolate({
                inputRange: [0, 260],
                outputRange: [1, 0.6],
                extrapolate: "clamp" as const,
              }),
            }
          : null),
      };

  const sections = React.Children.toArray(children).filter(Boolean);
  // Under the launch splash, the sections wait and rise in step with its exit instead of finishing unseen.
  const held = useHeldBySplash();

  return (
    // Android too: edge-to-edge windows no longer shrink for the keyboard, so it used to cover the field being typed
    // in. With the padding the list shrinks and the native scroll view brings the focused field into view.
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <StatusBar style="light" />
      <Animated.ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior="never"
        decelerationRate="normal"
        scrollEventThrottle={16}
        scrollEnabled={!scrollLocked}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
        onLayout={collapsing ? (e) => setViewHeight(e.nativeEvent.layout.height) : undefined}
        contentContainerStyle={{ paddingBottom: paddingBottom + closeRoom }}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={!!refreshing}
              onRefresh={onRefresh}
              tintColor={color.blue}
            />
          ) : undefined
        }
      >
        {header ? (
          <Animated.View
            style={[styles.header, collapsing && styles.headerOnTop, headerStyle]}
            onLayout={collapsing ? (e) => setHeaderHeight(e.nativeEvent.layout.height) : undefined}
          >
            <ScrollLockContext.Provider value={setScrollLocked}>
              <HeaderPinContext.Provider value={pinHeader ? setMeasuredPin : null}>
                <HeaderCollapseContext.Provider value={collapse}>{header}</HeaderCollapseContext.Provider>
              </HeaderPinContext.Provider>
            </ScrollLockContext.Provider>
          </Animated.View>
        ) : null}
        {stickyHeader ? (
          <Animated.View
            style={[styles.sticky, pin?.strip]}
            onLayout={(e) => setStickyTop(e.nativeEvent.layout.y)}
          >
            {stickyHeader}
          </Animated.View>
        ) : null}
        <RevealFieldContext.Provider value={revealField}>
        <View
          ref={bodyRef}
          style={styles.body}
          onLayout={(e) => {
            bodyTop.current = e.nativeEvent.layout.y;
            if (collapsing) setBodyHeight(e.nativeEvent.layout.height);
          }}
        >
          {sections.map((child, i) =>
            i < ANIMATED_SECTIONS ? (
              <FadeIn
                key={(child as React.ReactElement).key ?? i}
                delay={staggerDelay(i, 60)}
                hold={held}
              >
                {child}
              </FadeIn>
            ) : (
              <View key={(child as React.ReactElement).key ?? i}>{child}</View>
            ),
          )}
        </View>
        </RevealFieldContext.Provider>
      </Animated.ScrollView>
      {stickyHeader && pin ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.statusFill, { height: insets.top, backgroundColor: stickyColor }, pin.fill]}
        />
      ) : null}
      {bottomBar ? (
        <View
          style={[styles.bottom, { paddingBottom: bottomInset + space.md }]}
          pointerEvents="box-none"
        >
          {bottomBar}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

type FieldRef = Pick<React.ComponentRef<typeof View>, "measureLayout">;
const RevealFieldContext = createContext<((field: FieldRef) => void) | null>(null);

/** Scrolls the screen to a field in its content (TextField and DateField `revealOn`). Null outside an AppScreen. */
export function useRevealField() {
  return useContext(RevealFieldContext);
}

/** Space left above a field brought into view: its section title and label. */
const FIELD_TOP = 140;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: color.background,
  },
  header: {
    position: "relative",
    zIndex: 0,
  },
  headerOnTop: {
    // A collapsing header stays above the content, which slides under its pinned part.
    zIndex: 3,
  },
  sticky: {
    // Above the body, which slides under the pinned strip.
    position: "relative",
    zIndex: 2,
  },
  statusFill: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  body: {
    // Positioned so zIndex applies on web too: content slides over the header.
    position: "relative",
    zIndex: 1,
    paddingHorizontal: space.xl,
    paddingTop: space.xxl,
    gap: space.xxl,
  },
  bottom: {
    position: "absolute",
    left: space.xl,
    right: space.xl,
    bottom: 0,
  },
});
