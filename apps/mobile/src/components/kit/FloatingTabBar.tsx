import type { BottomTabBarProps } from "expo-router/tabs";
import { useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { useReducedMotion, usePressDepth } from "./motion";
import { color, depth, sheen, radius, space, type } from "./theme";

export type TabItem = {
  label: string;
  icon: IconName;
  /** Filled icon shown while the tab is active. */
  iconActive: IconName;
};

type FloatingTabBarProps = BottomTabBarProps & {
  /** Icon and label per route name. Routes not listed are not shown. */
  items: Record<string, TabItem>;
  /** Route name drawn as the raised coral button in the middle. */
  center: string;
};

const CENTER_SIZE = 60;

/**
 * White bottom bar with rounded top corners and a raised coral action in
 * the middle. Every tab has an icon and a short label (iOS); the active tab
 * shows a filled icon and a darker label that springs up slightly.
 * Use as `<Tabs tabBar={(props) => <FloatingTabBar {...props} items={…} center="…" />}>`.
 */
export function FloatingTabBar({
  state,
  emitter,
  navigateToTab,
  insets,
  items,
  center,
}: FloatingTabBarProps) {
  const routes = state.routes.filter((r) => items[r.name]);

  function press(routeKey: string, focused: boolean) {
    const event = emitter.emit({ type: "tabPress", target: routeKey, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) navigateToTab(routeKey);
  }

  return (
    <View
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.md) }]}
      accessibilityRole="tablist"
    >
      {routes.map((route) => {
        const item = items[route.name];
        if (!item) return null;
        const focused = state.routes[state.index]?.key === route.key;
        const onPress = () => press(route.key, focused);
        return route.name === center ? (
          <CenterTab key={route.key} item={item} focused={focused} onPress={onPress} />
        ) : (
          <Tab key={route.key} item={item} focused={focused} onPress={onPress} />
        );
      })}
    </View>
  );
}

function useFocusSpring(focused: boolean) {
  const reduce = useReducedMotion();
  const v = useRef(new Animated.Value(focused ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) {
      v.setValue(focused ? 1 : 0);
      return;
    }
    Animated.spring(v, {
      toValue: focused ? 1 : 0,
      useNativeDriver: true,
      speed: 18,
      bounciness: 10,
    }).start();
  }, [focused, reduce, v]);
  return v;
}

type TabProps = { item: TabItem; focused: boolean; onPress: () => void };

function Tab({ item, focused, onPress }: TabProps) {
  const press = usePressDepth({ maxTilt: 0, sink: 0.88 });
  const on = useFocusSpring(focused);

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      onLayout={press.onLayout}
      style={styles.tab}
      hitSlop={4}
    >
      <Animated.View style={[styles.tabInner, press.style]}>
        <Animated.View
          style={{
            transform: [
              { translateY: on.interpolate({ inputRange: [0, 1], outputRange: [0, -1] }) },
            ],
          }}
        >
          <Icon
            name={focused ? item.iconActive : item.icon}
            size={24}
            color={focused ? color.text : color.textSubtle}
          />
        </Animated.View>
        <Text
          style={[styles.tabLabel, focused && styles.tabLabelOn]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
        >
          {item.label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

function CenterTab({ item, focused, onPress }: TabProps) {
  const press = usePressDepth({ maxTilt: 0, sink: 0.9 });
  const on = useFocusSpring(focused);

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      onLayout={press.onLayout}
      style={styles.centerSlot}
    >
      <Animated.View
        style={[
          styles.centerRing,
          press.style,
          {
            transform: [
              ...press.style.transform,
              { translateY: on.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) },
            ],
          },
        ]}
      >
        <View style={styles.centerButton}>
          <Icon name={focused ? item.iconActive : item.icon} size={26} color={color.graphite} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Docked to the bottom edge, top corners rounded; soft 3D from its edge
  // (lit top lip, faint rim) and a top-lit sheen, with almost no shadow.
  bar: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingTop: space.md,
    paddingHorizontal: space.sm,
    backgroundColor: color.card,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: depth.tabBar,
    backgroundImage: sheen.light,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  tabInner: {
    alignItems: "center",
    gap: 3,
  },
  tabLabel: {
    ...type.micro,
    // textMuted (~5.9:1 on white); textSubtle was ~3.4:1, too faint at 11pt.
    color: color.textMuted,
  },
  tabLabelOn: {
    color: color.text,
  },
  centerSlot: {
    flex: 1,
    alignItems: "center",
    marginTop: -(CENTER_SIZE / 2 + space.md),
  },
  centerRing: {
    padding: 5,
    borderRadius: (CENTER_SIZE + 10) / 2,
    backgroundColor: color.background,
  },
  centerButton: {
    width: CENTER_SIZE,
    height: CENTER_SIZE,
    borderRadius: CENTER_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coral,
    boxShadow: depth.buttonAccent,
    backgroundImage: sheen.coral,
  },
});
