import type { BottomTabBarProps } from "expo-router/tabs";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { SPRING, useReducedMotion, usePressDepth } from "./motion";
import { color, depth, font, sheen, radius, space, type } from "./theme";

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
  /** A control in the middle instead of a route (the rider's Online button): usually <CenterAction>. */
  centerAction?: ReactNode;
  /** A count on a tab, per route name; 0 shows nothing. */
  counts?: Record<string, { value: number; label: string }>;
};

const CENTER_SIZE = 60;

/**
 * White bottom bar with rounded top corners and a raised coral action in
 * the middle. Inactive tabs show only an outline icon; the active tab shows
 * its filled icon in blue with its label beneath. The middle is a route (`center`) or a control (`centerAction`).
 * Use as `<Tabs tabBar={(props) => <FloatingTabBar {...props} items={…} center="…" />}>`.
 */
export function FloatingTabBar({
  state,
  emitter,
  navigateToTab,
  insets,
  items,
  center,
  centerAction,
  counts,
}: FloatingTabBarProps) {
  const routes = state.routes.filter((r) => items[r.name]);
  const middle = Math.floor(routes.length / 2);

  function press(routeKey: string, focused: boolean) {
    const event = emitter.emit({ type: "tabPress", target: routeKey, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) navigateToTab(routeKey);
  }

  return (
    <View
      style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.md) }]}
      accessibilityRole="tablist"
    >
      {routes.map((route, i) => {
        const item = items[route.name];
        if (!item) return null;
        const focused = state.routes[state.index]?.key === route.key;
        const onPress = () => press(route.key, focused);
        return (
          <Fragment key={route.key}>
            {centerAction && i === middle ? centerAction : null}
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

/** Height of the label line; inactive icons drop by half of it to sit centred. */
const LABEL_LINE = 16;

function Tab({ item, focused, onPress, count }: TabProps) {
  const press = usePressDepth({ maxTilt: 0, sink: 0.88 });
  const on = useFocusSpring(focused);

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={count && count.value > 0 ? `${item.label}, ${count.label}` : item.label}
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
          style={[
            styles.iconSlot,
            {
              transform: [
                {
                  translateY: on.interpolate({
                    inputRange: [0, 1],
                    outputRange: [(LABEL_LINE + 2) / 2, 0],
                  }),
                },
              ],
            },
          ]}
        >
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
        </Animated.View>
        {/* Only the active tab is labelled; the label keeps its space so the
            bar never changes height, and the tab's name is always read out. */}
        <Animated.Text
          style={[
            styles.tabLabel,
            {
              opacity: on,
              transform: [{ translateY: on.interpolate({ inputRange: [0, 1], outputRange: [-4, 0] }) }],
            },
          ]}
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          {item.label}
        </Animated.Text>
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

type CenterActionProps = {
  icon: IconName;
  label: string;
  /** Spoken name, when the label is a state ("Offline"). */
  accessibilityLabel?: string;
  on: boolean;
  busy?: boolean;
  onPress: () => void;
};

/**
 * A raised on/off control in the middle of the bar, with its state always written under it. Graphite when off, green
 * when on: coral stays with the screen's own main action.
 */
export function CenterAction({ icon, label, accessibilityLabel, on, busy, onPress }: CenterActionProps) {
  const press = usePressDepth({ maxTilt: 0, sink: 0.9 });
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ checked: on, disabled: !!busy, busy: !!busy }}
      disabled={busy}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      onLayout={press.onLayout}
      style={[styles.centerSlot, styles.actionSlot]}
    >
      <Animated.View style={[styles.centerRing, press.style]}>
        <View style={[styles.centerButton, on ? styles.actionOn : styles.actionOff]}>
          {busy ? <ActivityIndicator color={color.white} /> : <Icon name={icon} size={26} color={color.white} />}
        </View>
      </Animated.View>
      <Text style={[styles.actionLabel, on && styles.actionLabelOn]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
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
    gap: 2,
  },
  iconSlot: {
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  tabLabel: {
    ...type.micro,
    lineHeight: LABEL_LINE,
    fontFamily: font.bold,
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
  // Wider than a tab, so "Going online…" fits.
  actionSlot: {
    flex: 1.4,
  },
  actionOff: {
    backgroundColor: color.graphite,
    boxShadow: depth.buttonPrimary,
    backgroundImage: sheen.dark,
  },
  actionOn: {
    backgroundColor: color.success,
    boxShadow: depth.buttonPrimary,
    backgroundImage: "none",
  },
  actionLabel: {
    ...type.micro,
    lineHeight: LABEL_LINE,
    fontFamily: font.bold,
    color: color.text,
  },
  actionLabelOn: {
    color: color.success,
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
