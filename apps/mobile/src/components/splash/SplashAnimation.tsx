import {
  logoMark,
  logoVariants,
  uiMotion,
  type LogoLayer,
} from "@norte/shared";
import type React from "react";
import { forwardRef, useEffect, useRef, type ComponentType } from "react";
import { Animated, Easing, Platform } from "react-native";
import Svg, { ClipPath, Defs, G, Path } from "react-native-svg";

import { splashTimeline } from "@/lib/splash-timeline";

import { EASE_OUT, useReducedMotion } from "../kit/motion";
import {
  SPLASH_MARK_HEIGHT,
  SPLASH_MARK_WIDTH,
  SplashFinalFrame,
  SplashLayout,
} from "./SplashFinalFrame";

/**
 * Animated components pass `collapsable={false}`; on web react-native-svg forwards it to the DOM element and React
 * warns. Drop it there; native keeps the plain components.
 */
function withoutCollapsable<P extends object>(
  C: ComponentType<P>,
): ComponentType<P> {
  if (Platform.OS !== "web") return C;
  const Stripped = forwardRef<unknown, P & { collapsable?: boolean }>(
    ({ collapsable: _collapsable, ...rest }, ref) => (
      <C ref={ref} {...(rest as P)} />
    ),
  );
  Stripped.displayName = `WebSafe(${C.displayName ?? C.name ?? "Svg"})`;
  return Stripped as unknown as ComponentType<P>;
}

const AnimatedPath = Animated.createAnimatedComponent(withoutCollapsable(Path));

const LAYERS: readonly LogoLayer[] = ["top", "middle", "base"];

/** ms the outline takes to thin away once a piece has filled. */
const STROKE_OUT = 240;
/** ms after a piece closes before its outline thins away. */
const STROKE_OUT_DELAY = 120;
/** ms the fill takes to come in. */
const FILL_IN = 200;
/**
 * The draw spring counts as landed once the outline is within 0.3% of closed and nearly still (~0.88 s for the
 * draw spring, matching `closeFraction`). Each piece fills only then, so the whole outline is traced first, even
 * when frames are slow.
 */
const DRAW_LANDED = {
  restDisplacementThreshold: 0.003,
  restSpeedThreshold: 0.02,
};
/**
 * Each outline is clipped to its own piece, so only the inner half of the stroke shows. That keeps the outlines off
 * each other where the pieces run close (their tips at the corner) and traces exactly the final silhouette. The
 * stroke is drawn at twice the token width so the visible line keeps the token's weight.
 */
const INSIDE_STROKE = 2;
const clipId = (layer: LogoLayer) => `norte-splash-clip-${layer}`;

type PieceValues = {
  draw: Animated.Value;
  fill: Animated.Value;
  strokeOut: Animated.Value;
};

/**
 * Launch splash, "B spring, gentle" (docs/superpowers/specs/2026-12-09-splash-screen-design.md): the white mark's
 * outline draws piece by piece on spring physics and each piece fills in place, while the whole mark springs to size.
 * Every piece is drawn at its final position (no per-piece scaling), so once the outlines meet nothing moves or snaps. The emblem
 * stands alone (no wordmark or tagline) and holds briefly once complete. Calls `onFinished` once, when the whole animation has actually completed (not
 * on a clock: under a busy JS thread springs fall behind real time), or after `safetyMs` if it stalls.
 */
export function SplashAnimation({
  onFinished,
  background = true,
  scaleProbeRef,
}: {
  onFinished: () => void;
  /**
   * Filled with a function that reports the emblem's scale (spring × drift) when the overlay leaves, making it exact
   * first if the animation was cut short (e.g. by the safety cap on a slow device), so the flight starts from the
   * emblem's true size. Answers at once, without a native round trip.
   */
  scaleProbeRef?: React.MutableRefObject<(() => Promise<number>) | null>;
  /** Off when the splash overlay draws the blue itself. */
  background?: boolean;
}) {
  const reduce = useReducedMotion();
  const s = uiMotion.splash;
  const t = splashTimeline();
  const fills = logoVariants.onBlue;

  const pieces = useRef<Record<LogoLayer, PieceValues>>(
    Object.fromEntries(
      LAYERS.map((l) => [
        l,
        {
          draw: new Animated.Value(0),
          fill: new Animated.Value(0),
          strokeOut: new Animated.Value(1),
        },
      ]),
    ) as Record<LogoLayer, PieceValues>,
  ).current;
  const markScale = useRef(new Animated.Value(s.mark.from)).current;
  // After the last piece closes the emblem keeps moving toward the viewer; the overlay's exit zoom picks up from it.
  const drift = useRef(new Animated.Value(1)).current;
  // True once every animation, the scale springs included, has completed on its own.
  const ranToEnd = useRef(false);
  useEffect(() => {
    if (!scaleProbeRef) return;
    // Never ask the native driver for the value (its callback can fail to fire on Android's new architecture, which
    // left the splash stuck). If the animation ran to the end, the scale is known exactly; if it was cut short, set
    // the scale to its end value so the known number is also the true one.
    scaleProbeRef.current = () => {
      if (!ranToEnd.current) {
        markScale.stopAnimation();
        drift.stopAnimation();
        markScale.setValue(1);
        drift.setValue(s.drift);
      }
      return Promise.resolve(s.drift);
    };
    return () => {
      scaleProbeRef.current = null;
    };
  }, [scaleProbeRef, markScale, drift, s.drift]);
  const finished = useRef(onFinished);
  finished.current = onFinished;

  useEffect(() => {
    if (reduce) {
      finished.current();
      return;
    }
    const spring = (
      value: Animated.Value,
      cfg: { stiffness: number; damping: number; mass: number },
      useNativeDriver: boolean,
      landed?: {
        restDisplacementThreshold: number;
        restSpeedThreshold: number;
      },
    ) =>
      Animated.spring(value, {
        toValue: 1,
        stiffness: cfg.stiffness,
        damping: cfg.damping,
        mass: cfg.mass,
        useNativeDriver,
        ...landed,
      });

    // Each piece: draw (spring) → then fill in place, and the outline thins away. Chained, so a slow frame rate
    // delays the fill instead of letting it run ahead of the drawing. SVG props can't use the native driver.
    const perPiece = LAYERS.map((layer) => {
      const v = pieces[layer];
      return Animated.sequence([
        Animated.delay(t.pieceStart[layer]),
        spring(v.draw, s.draw, false, DRAW_LANDED),
        Animated.parallel([
          Animated.timing(v.fill, {
            toValue: 1,
            duration: FILL_IN,
            easing: EASE_OUT,
            useNativeDriver: false,
          }),
          Animated.sequence([
            Animated.delay(STROKE_OUT_DELAY),
            Animated.timing(v.strokeOut, {
              toValue: 0,
              duration: STROKE_OUT,
              easing: EASE_OUT,
              useNativeDriver: false,
            }),
          ]),
        ]),
      ]);
    });

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      finished.current();
    };

    const all = Animated.parallel([
      ...perPiece,
      Animated.sequence([
        Animated.delay(t.pieceStart.top),
        spring(markScale, s.mark, true),
      ]),
      // The finished emblem drifts toward the viewer at a steady speed until the planned end, so it is seen whole
      // but never stops: the exit zoom continues at the same speed (splashExit).
      Animated.sequence([
        Animated.delay(t.driftFrom),
        Animated.timing(drift, {
          toValue: s.drift,
          duration: t.finishedAt - t.driftFrom,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      ]),
    ]);
    all.start(({ finished: completed }) => {
      if (!completed) return;
      ranToEnd.current = true;
      finish();
    });
    const safety = setTimeout(finish, t.safetyMs);
    return () => {
      done = true;
      all.stop();
      clearTimeout(safety);
    };
    // Plays once per mount; the values and timeline are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);

  if (reduce) return <SplashFinalFrame background={background} />;

  return (
    <SplashLayout
      background={background}
      mark={
        <Animated.View
          style={{
            transform: [{ scale: Animated.multiply(markScale, drift) }],
          }}
        >
          <Svg
            width={SPLASH_MARK_WIDTH}
            height={SPLASH_MARK_HEIGHT}
            viewBox={logoMark.viewBox}
          >
            <Defs>
              {LAYERS.map((layer) => (
                <ClipPath key={layer} id={clipId(layer)}>
                  <Path d={logoMark.paths[layer]} />
                </ClipPath>
              ))}
            </Defs>
            {LAYERS.map((layer) => {
              const v = pieces[layer];
              const len = logoMark.lengths[layer];
              return (
                <G key={layer}>
                  <AnimatedPath
                    d={logoMark.paths[layer]}
                    fill={fills[layer]}
                    fillOpacity={v.fill}
                  />
                  {/*
                   * The outline is two strokes leaving the path's start in opposite directions. The start is
                   * halfway round from logoMark.corner, so the two ends meet, and the outline closes, in the corner
                   * where all three pieces join. Clipped to the piece (INSIDE_STROKE), so outlines never overlap.
                   */}
                  <G clipPath={`url(#${clipId(layer)})`}>
                    {([1, -1] as const).map((dir) => (
                      <AnimatedPath
                        key={dir}
                        d={logoMark.paths[layer]}
                        fill="none"
                        stroke={fills[layer]}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        strokeDasharray={[len, len]}
                        // Forward: offset L → L/2 shows [0, L/2]. Backward: offset −L → −L/2 shows [L/2, L].
                        strokeDashoffset={v.draw.interpolate({
                          inputRange: [0, 1],
                          outputRange: [dir * len, (dir * len) / 2],
                          extrapolate: "clamp",
                        })}
                        // Thicker while the spring is fastest (mid-travel), thin at rest, then gone once filled.
                        strokeWidth={Animated.multiply(
                          v.draw.interpolate({
                            inputRange: [0, 0.5, 1],
                            outputRange: [
                              s.strokeRest * INSIDE_STROKE,
                              s.strokePeak * INSIDE_STROKE,
                              s.strokeRest * INSIDE_STROKE,
                            ],
                            extrapolate: "clamp",
                          }),
                          v.strokeOut,
                        )}
                        // Hidden until the piece starts drawing, so no round-cap dot shows at the start point.
                        strokeOpacity={v.draw.interpolate({
                          inputRange: [0, 0.02],
                          outputRange: [0, 1],
                          extrapolate: "clamp",
                        })}
                      />
                    ))}
                  </G>
                </G>
              );
            })}
          </Svg>
        </Animated.View>
      }
    />
  );
}
