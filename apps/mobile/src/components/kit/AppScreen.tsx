import React, { useRef } from "react";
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

import { FadeIn, useReducedMotion } from "./motion";
import { color, space } from "./theme";

type AppScreenProps = {
  /** Dark header block, usually <AppHeader>. Scrolls with a soft parallax. */
  header?: React.ReactNode;
  children: React.ReactNode;
  /** Floating action pinned to the bottom, usually <BottomBar>. */
  bottomBar?: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
};

/** ms between each section's entrance. */
const STAGGER = 50;
/** Only the sections visible on arrival animate; the rest are simply there. */
const ANIMATED_SECTIONS = 4;

/**
 * Light page: dark header on top (parallax), content sections that rise in
 * one after another, and an optional floating action.
 */
export function AppScreen({ header, children, bottomBar, refreshing, onRefresh }: AppScreenProps) {
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const scrollY = useRef(new Animated.Value(0)).current;

  // Header lags the scroll slightly (~18%) so the content glides over it, and
  // stretches a touch when the page is pulled down.
  const headerStyle = reduce
    ? undefined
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

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <StatusBar style="light" />
      <Animated.ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior="never"
        decelerationRate="normal"
        scrollEventThrottle={16}        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
          useNativeDriver: true,
        })}
        contentContainerStyle={{ paddingBottom: (bottomBar ? 112 : space.xxxl) + insets.bottom }}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={!!refreshing}
              onRefresh={onRefresh}
              tintColor={color.coral}
            />
          ) : undefined
        }
      >
        {header ? (
          <Animated.View style={[styles.header, headerStyle]} renderToHardwareTextureAndroid>
            {header}
          </Animated.View>
        ) : null}
        <View style={styles.body}>
          {sections.map((child, i) =>
            i < ANIMATED_SECTIONS ? (
              <FadeIn
                key={(child as React.ReactElement).key ?? i}
                delay={60 + i * STAGGER}
                duration={360}
                distance={10}
              >
                {child}
              </FadeIn>
            ) : (
              <View key={(child as React.ReactElement).key ?? i}>{child}</View>
            ),
          )}
        </View>
      </Animated.ScrollView>
      {bottomBar ? (
        <View
          style={[styles.bottom, { paddingBottom: insets.bottom + space.md }]}
          pointerEvents="box-none"
        >
          {bottomBar}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: color.background,
  },
  header: {
    position: "relative",
    zIndex: 0,
  },
  body: {
    // Positioned so zIndex applies on web too: content slides over the header.
    position: "relative",
    zIndex: 1,
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    gap: space.xxl,
  },
  bottom: {
    position: "absolute",
    left: space.xl,
    right: space.xl,
    bottom: 0,
  },
});
