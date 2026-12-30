import type { ArtKeys } from "./art-types";

/** Straight steps used to draw each eased move; the native driver ignores `easing` on an interpolation. */
const STEPS = 8;
/** Smallest gap between two times, so every input range keeps increasing. */
const GAP = 0.00001;

/**
 * Turns a layer's keyframes into an `interpolate` range on the scene clock: repeats them `loops` times and, unless the
 * track is linear, follows an ease-in-out curve between keyframes.
 */
export function trackRange(
  keys: ArtKeys,
  loops = 1,
  linear = false,
): { inputRange: number[]; outputRange: number[] } {
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  const add = (time: number, value: number) => {
    const last = inputRange[inputRange.length - 1];
    inputRange.push(last === undefined ? time : Math.max(time, last + GAP));
    outputRange.push(value);
  };
  for (let loop = 0; loop < loops; loop += 1) {
    keys.forEach(([t = 0, v = 0], i) => {
      const before = i > 0 ? keys[i - 1] : undefined;
      if (before && !linear) {
        const [t0 = 0, v0 = 0] = before;
        if (v0 !== v) {
          for (let s = 1; s < STEPS; s += 1) {
            const u = s / STEPS;
            const eased = (1 - Math.cos(Math.PI * u)) / 2;
            add((loop + t0 + (t - t0) * u) / loops, v0 + (v - v0) * eased);
          }
        }
      }
      add((loop + t) / loops, v);
    });
  }
  return { inputRange, outputRange };
}
