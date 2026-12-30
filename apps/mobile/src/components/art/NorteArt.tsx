import { memo, useEffect, useMemo, useState } from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, { G, Path } from "react-native-svg";

import { LOOP_NATIVE_DRIVER, useReducedMotion } from "../kit/motion";
import { ART_PARTS } from "./art-parts";
import { ART_SCENES, type ArtName } from "./art-scenes";
import { trackRange } from "./art-timing";
import type { ArtNode, ArtTrack } from "./art-types";

/** The soft circle behind a drawing. */
const BACKDROP = new Set(["blob", "disc"]);
/** A layer scaled to exactly 0 has no inverse transform, which some Android versions refuse to draw. */
const MIN_SCALE = 0.001;

type NorteArtProps = {
  name: ArtName;
  /** Width and height in points. */
  size?: number;
  /** `false` plays once and stops on the last frame, for a one-time moment such as "delivered". */
  loop?: boolean;
  /** `false` holds a still frame, e.g. while the screen is out of view. */
  playing?: boolean;
  /** Hide the soft circle when the drawing sits on a coloured surface. */
  backdrop?: boolean;
  /** Screen-reader text. Pass "" when text beside the drawing already says it. */
  label?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * Norte's animated drawings: the pigeon doing each feature, and the feature icons. Every moving layer is its own small
 * `Svg` inside an `Animated.View`, so only transforms and opacity animate and the whole scene runs on the native driver
 * from one clock. Shows a still frame when the OS asks for reduced motion.
 */
export const NorteArt = memo(function NorteArt({
  name,
  size = 240,
  loop = true,
  playing = true,
  backdrop = true,
  label,
  style,
}: NorteArtProps) {
  const scene = ART_SCENES[name];
  const reduce = useReducedMotion();
  const [clock] = useState(() => new Animated.Value(scene.still));
  const moving = playing && !reduce;

  useEffect(() => {
    if (!moving) {
      clock.setValue(scene.still);
      return;
    }
    const start = loop ? 0 : (scene.start ?? 0);
    clock.setValue(start);
    const run = Animated.timing(clock, {
      toValue: 1,
      duration: scene.duration * (1 - start),
      easing: Easing.linear,
      useNativeDriver: LOOP_NATIVE_DRIVER,
      isInteraction: false,
    });
    const animation = loop ? Animated.loop(run) : run;
    animation.start();
    return () => animation.stop();
  }, [clock, loop, moving, scene]);

  const nodes = useMemo(
    () => scene.nodes.filter((n) => backdrop || !BACKDROP.has(n.id)),
    [backdrop, scene],
  );
  const text = label ?? scene.label;

  return (
    <View
      accessible={text !== ""}
      accessibilityRole={text ? "image" : undefined}
      accessibilityLabel={text || undefined}
      accessibilityElementsHidden={text === ""}
      importantForAccessibility={text ? "yes" : "no-hide-descendants"}
      pointerEvents="none"
      style={[{ width: size, height: size }, style]}
    >
      <Layers nodes={nodes} clock={clock} size={size} box={scene.size} />
    </View>
  );
});

type LayerContext = { clock: Animated.Value; size: number; box: number };

/** Draws layers in order; still neighbours share one `Svg` to keep the view count down. */
function Layers({
  nodes,
  ...ctx
}: { nodes: readonly ArtNode[] } & LayerContext) {
  const groups: ArtNode[][] = [];
  let open: ArtNode[] | null = null;
  for (const node of nodes) {
    if (node.tracks || node.kids) {
      groups.push([node]);
      open = null;
    } else if (open) {
      open.push(node);
    } else {
      open = [node];
      groups.push(open);
    }
  }
  return groups.map((group) => {
    const first = group[0];
    if (!first) return null;
    return first.tracks || first.kids ? (
      <MovingLayer key={first.id} node={first} {...ctx} />
    ) : (
      <Drawing key={first.id} nodes={group} box={ctx.box} />
    );
  });
}

function MovingLayer({ node, ...ctx }: { node: ArtNode } & LayerContext) {
  const { clock, size, box } = ctx;
  const motion = useMemo(
    () => layerMotion(node, clock, size, box),
    [box, clock, node, size],
  );
  return (
    <Animated.View style={[StyleSheet.absoluteFill, motion]}>
      {node.art || node.part ? <Drawing nodes={[node]} box={box} /> : null}
      {node.kids ? <Layers nodes={node.kids} {...ctx} /> : null}
    </Animated.View>
  );
}

function layerMotion(
  node: ArtNode,
  clock: Animated.Value,
  size: number,
  box: number,
) {
  const { tracks, pivot } = node;
  if (!tracks) return null;
  const unit = size / box;
  const value = (key: ArtTrack, map: (v: number) => number) => {
    const keys = tracks[key];
    if (!keys) return null;
    const range = trackRange(keys, node.loops, node.linear?.includes(key));
    return { ...range, outputRange: range.outputRange.map(map) };
  };
  const number = (key: ArtTrack, map: (v: number) => number) => {
    const range = value(key, map);
    return range ? clock.interpolate(range) : null;
  };
  const points = (v: number) => v * unit;
  const scaled = (v: number) => Math.max(v, MIN_SCALE);

  const x = number("x", points);
  const y = number("y", points);
  const turn = value("rotate", (v) => v);
  const scale = number("scale", scaled);
  const scaleX = number("scaleX", scaled);
  const scaleY = number("scaleY", scaled);
  const opacity = number("opacity", (v) => v);

  // Views turn around their centre, so move the pivot there, turn, and move back.
  const [px = box / 2, py = box / 2] = pivot ?? [];
  const cx = (px - box / 2) * unit;
  const cy = (py - box / 2) * unit;
  const transform = [
    ...(x ? [{ translateX: x }] : []),
    ...(y ? [{ translateY: y }] : []),
    { translateX: cx },
    { translateY: cy },
    ...(turn
      ? [
          {
            rotate: clock.interpolate({
              inputRange: turn.inputRange,
              outputRange: turn.outputRange.map((v) => `${v}deg`),
            }),
          },
        ]
      : []),
    ...(scale ? [{ scale }] : []),
    ...(scaleX ? [{ scaleX }] : []),
    ...(scaleY ? [{ scaleY }] : []),
    { translateX: -cx },
    { translateY: -cy },
  ];
  return opacity ? { opacity, transform } : { transform };
}

/** The artwork of one or more layers. */
const Drawing = memo(function Drawing({
  nodes,
  box,
}: {
  nodes: readonly ArtNode[];
  box: number;
}) {
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${box} ${box}`}
      style={StyleSheet.absoluteFill}
    >
      {nodes.map((node) => (
        <Artwork key={node.id} node={node} />
      ))}
    </Svg>
  );
});

function Artwork({ node }: { node: ArtNode }) {
  const paths = (
    <>
      {node.art?.map((s, i) => (
        <Path
          key={i}
          d={s.d}
          fill={s.fill ?? "none"}
          stroke={s.stroke}
          strokeWidth={s.w}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={s.o}
        />
      ))}
      {node.part
        ? ART_PARTS[node.part]?.map(([d, fill], i) => (
            <Path key={i} d={d} fill={fill} />
          ))
        : null}
    </>
  );
  if (!node.at) return paths;
  const [scale = 1, x = 0, y = 0] = node.at;
  return <G transform={`translate(${x} ${y}) scale(${scale})`}>{paths}</G>;
}
