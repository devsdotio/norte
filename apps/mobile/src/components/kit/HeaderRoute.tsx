import { useEffect, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { SPRING, useReducedMotion } from "./motion";
import { color } from "./theme";

const WIDTH = 220;
const HEIGHT = 104;
/** Where the route ends, in the drawing's points. */
const END = { x: 180, y: 58 };
const PIN = 40;

/**
 * Decoration for a plain blue header: a delivery route across its right side, its pin dropping in once. Faint enough
 * to read white text over, and silent for screen readers.
 */
export function HeaderRoute() {
  const reduce = useReducedMotion();
  const [drop] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduce) {
      drop.setValue(1);
      return;
    }
    const anim = Animated.spring(drop, { toValue: 1, delay: 180, useNativeDriver: true, ...SPRING.select });
    anim.start();
    return () => anim.stop();
  }, [drop, reduce]);

  return (
    <View
      pointerEvents="none"
      style={styles.clip}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={styles.drawing}>
        <Svg width={WIDTH} height={HEIGHT}>
          <Path
            d={`M-4 88C30 102 46 60 80 62S116 100 146 92 158 66 ${END.x} ${END.y}`}
            stroke={color.white}
            strokeWidth={3}
            strokeLinecap="round"
            strokeDasharray="2 10"
            fill="none"
          />
          <Circle cx={END.x} cy={END.y} r={5} fill={color.white} />
        </Svg>
        <Animated.View
          style={[
            styles.pin,
            {
              opacity: drop.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: "clamp" }),
              transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) }],
            },
          ]}
        >
          <Svg width={PIN} height={PIN} viewBox="0 0 24 24">
            <Path
              d="M12 1.5a7.5 7.5 0 0 0-7.5 7.5c0 5.3 7.5 13.5 7.5 13.5S19.5 14.3 19.5 9A7.5 7.5 0 0 0 12 1.5Zm0 10.3a2.8 2.8 0 1 1 0-5.6 2.8 2.8 0 0 1 0 5.6Z"
              fill={color.white}
            />
          </Svg>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    ...StyleSheet.absoluteFill,
    overflow: "hidden",
  },
  drawing: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: WIDTH,
    height: HEIGHT,
    opacity: 0.22,
  },
  pin: {
    position: "absolute",
    left: END.x - PIN / 2,
    top: END.y - PIN + 2,
  },
});
