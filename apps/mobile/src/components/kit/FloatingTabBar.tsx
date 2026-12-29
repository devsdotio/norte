import type { BottomTabBarProps } from "expo-router/tabs";
import { Fragment, useEffect, useRef } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { SPRING, useReducedMotion, usePressDepth } from "./motion";
import { color, edge, font, radius, space, type } from "./theme";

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
  center?: string;
  /** A count on a tab, per route name; 0 shows nothing. */
  counts?: Record<string, { value: number; label: string }>;
};

const CENTER_SIZE = 60;

/**
 * White bottom bar with rounded top corners and a raised coral action in
 * the middle. Every tab has its label beneath; the active tab is blue with a
 * filled icon. The middle can be a route (`center`).
 * Use as `<Tabs tabBar={(props) => <FloatingTabBar {...props} items={…} center="…" />}>`.
 */
export function FloatingTabBar({
  state,
  emitter,
  navigateToTab,
  insets,
  items,
  center,
  counts,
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
        return (
          <Fragment key={route.key}>
            {route.name === center ? (
              <CenterTab item={item} focused={focused} onPress={onPress} />
            ) : (
              <Tab item={item} focused={focused} onPress={onPress} count={counts?.[route.name]} />
            )}
          </Fragment>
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
      ...SPRING.select,
    }).start();
  }, [focused, reduce, v]);
  return v;
}

type TabProps = {
  item: TabItem;
  focused: boolean;
  onPress: () => void;
  count?: { value: number; label: string };
};

function Tab({ item, focused, onPress, count }: TabProps) {
  const press = usePressDepth({ sink: 0.88 });

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={count && count.value > 0 ? `${item.label}, ${count.label}` : item.label}
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      style={styles.tab}
      hitSlop={4}
    >
      <Animated.View style={[styles.tabInner, press.style]}>
        <View style={styles.iconSlot}>
          <Icon
            name={focused ? item.iconActive : item.icon}
            size={24}
            color={focused ? color.blue : color.textMuted}
          />
          {count && count.value > 0 ? (
            <View style={styles.count}>
              <Text style={styles.countText} maxFontSizeMultiplier={1.2}>
                {count.value > 9 ? "9+" : count.value}
              </Text>
            </View>
          ) : null}
        </View>
        <TabLabel label={item.label} focused={focused} />
      </Animated.View>
    </Pressable>
  );
}

/** Hidden from screen readers: the tab itself carries the name. */
function TabLabel({ label, focused }: { label: string; focused: boolean }) {
  return (
    <Text
      style={[styles.tabLabel, focused && styles.tabLabelOn]}
      numberOfLines={1}
      maxFontSizeMultiplier={1.2}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      {label}
    </Text>
  );
}

function CenterTab({ item, focused, onPress }: TabProps) {
  const press = usePressDepth({ sink: 0.9 });
  const on = useFocusSpring(focused);

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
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
      <TabLabel label={item.label} focused={focused} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Docked to the bottom edge, top corners rounded.
  bar: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingTop: space.md,
    paddingHorizontal: space.sm,
    backgroundColor: color.card,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    boxShadow: edge,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  tabInner: {
    alignItems: "center",
    gap: 2,
  },
  iconSlot: {
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  tabLabel: {
    ...type.micro,
    lineHeight: 16, // one fixed line, so the bar keeps its height
    fontFamily: font.bold,
    color: color.textMuted,
  },
  tabLabelOn: {
    // Electric Blue on white is ~4.9:1, enough for an 11pt bold label.
    color: color.blue,
  },
  count: {
    position: "absolute",
    top: 0,
    left: "50%",
    marginLeft: 2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.danger,
  },
  countText: {
    ...type.micro,
    lineHeight: 14,
    fontFamily: font.bold,
    color: color.white,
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
  },
});
