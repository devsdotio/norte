import { uiMotion, type LogoLayer } from "@norte/shared";

/**
 * Timing for the launch splash ("B spring, gentle"; docs/superpowers/specs/2026-12-09-splash-screen-design.md).
 * Pure so it can be unit-tested; SplashAnimation and the entry screen read everything from here.
 */

type SpringConfig = { stiffness: number; damping: number; mass: number };

/** ms a 0→1 damped spring takes to settle, simulated at 60 fps (semi-implicit Euler). */
export function springSettleMs({
  stiffness,
  damping,
  mass,
}: SpringConfig): number {
  const dt = 1 / 60;
  let x = 0;
  let v = 0;
  let steps = 0;
  while (steps < 600) {
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a * dt;
    x += v * dt;
    steps += 1;
    if (steps > 20 && Math.abs(x - 1) < 0.0008 && Math.abs(v) < 0.002) break;
  }
  return steps * dt * 1000;
}

const LAYERS: readonly LogoLayer[] = ["top", "middle", "base"];
/** ms before the first piece starts drawing (lets the first frame paint). */
const FIRST_PIECE_AT = 150;
/**
 * The animation reports its own end; this only caps one that stalls (e.g. no frames while the app is
 * backgrounded) so the app can still move on.
 */
const SAFETY_MS = 5000;

export type SplashTimeline = {
  pieceStart: Record<LogoLayer, number>;
  pieceClose: Record<LogoLayer, number>;
  /** When the finished emblem starts drifting toward the viewer (the last piece has closed). */
  driftFrom: number;
  /** Planned end on a smooth run. The splash leaves when the animation reports done, not at this time. */
  finishedAt: number;
  /** Latest the splash waits for a stalled animation. */
  safetyMs: number;
};

let cached: SplashTimeline | undefined;

export function splashTimeline(): SplashTimeline {
  if (cached) return cached;
  const s = uiMotion.splash;
  const closeAfter = s.closeFraction * springSettleMs(s.draw);
  const pieceStart = {} as Record<LogoLayer, number>;
  const pieceClose = {} as Record<LogoLayer, number>;
  LAYERS.forEach((layer, i) => {
    pieceStart[layer] = FIRST_PIECE_AT + i * s.stagger;
    pieceClose[layer] = pieceStart[layer] + closeAfter;
  });
  cached = {
    pieceStart,
    pieceClose,
    driftFrom: Math.max(...LAYERS.map((l) => pieceClose[l])),
    finishedAt: s.totalMs,
    safetyMs: SAFETY_MS,
  };
  return cached;
}

export type SplashExit = {
  duration: number;
  scaleTo: number;
  /** cubic-bezier control points x1, y1, x2, y2. */
  curve: readonly [number, number, number, number];
};

/** How the splash leaves: zooming through toward the viewer as it fades, or a plain quick fade under Reduce motion. */
export function splashExit(reduceMotion: boolean): SplashExit {
  if (reduceMotion)
    return { duration: uiMotion.duration.fast, scaleTo: 1, curve: [0, 0, 1, 1] };
  const { duration, scaleTo, curve } = uiMotion.splash.exit;
  return { duration, scaleTo, curve };
}

export type SplashPhase = "animating" | "holding" | "waiting" | "done";

/**
 * Where the splash is: still drawing, holding the last frame, holding with a spinner, or free to leave.
 * `animationDone` comes from the animation itself (never from comparing clock times, which can step backwards);
 * `holdMs` is how long the last frame has been held since then.
 */
export function splashPhase({
  animationDone,
  holdMs,
  ready,
  reduceMotion,
}: {
  animationDone: boolean;
  holdMs: number;
  ready: boolean;
  reduceMotion: boolean;
}): SplashPhase {
  if (!animationDone && !reduceMotion) return "animating";
  if (ready) return "done";
  return holdMs < uiMotion.splash.waitSpinnerAfter ? "holding" : "waiting";
}

/* Once per JS runtime, i.e. once per cold start. */
let played = false;

export function hasSplashPlayed(): boolean {
  return played;
}

export function markSplashPlayed(): void {
  played = true;
}

export function resetSplashForTests(): void {
  played = false;
}
