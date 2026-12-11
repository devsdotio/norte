/**
 * How the launch splash hands off to the first screen. Pure TS (no React) so it can be unit-tested; the splash
 * overlay and the sign-in shell both read it.
 *
 * - "none": no splash this launch (or it has gone): screens behave as usual.
 * - "covering": the splash is up and the first screen is drawing underneath it, holding its entrance.
 * - "leaving": the splash's exit has started; the screen plays its entrance in step with it.
 * - "landed": the emblem has arrived where the screen's own logo sits; the screen shows its logo.
 */
export type SplashHandoff = "none" | "covering" | "leaving" | "landed";

export type Rect = { x: number; y: number; width: number; height: number };

let state: SplashHandoff = "none";
const listeners = new Set<() => void>();
let target: (() => Promise<Rect | null>) | null = null;
let targetBackdrop: SplashBackdrop = "matches";
const targetWaiters = new Set<() => void>();

/**
 * What sits behind the target logo. "matches": the screen is the splash's own blue (the sign-in hero), so the blue can
 * drop at once. "differs": the screen is not all blue (Home), so the blue fades out while the emblem flies.
 */
export type SplashBackdrop = "matches" | "differs";

export function getSplashHandoff(): SplashHandoff {
  return state;
}

export function setSplashHandoff(next: SplashHandoff): void {
  if (next === state) return;
  state = next;
  for (const l of [...listeners]) l();
}

/**
 * Sets the state from inside a render (the splash's first render marks "covering"): the value is visible at once to
 * anything that reads it, but subscribers are told after the render, never during it (React forbids updating one
 * component while rendering another). `useSyncExternalStore` also re-checks the value on commit.
 */
export function primeSplashHandoff(next: SplashHandoff): void {
  if (next === state) return;
  state = next;
  queueMicrotask(() => {
    for (const l of [...listeners]) l();
  });
}

export function subscribeSplashHandoff(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * `promise`'s value, or `fallback` if it rejects or hasn't answered within `ms`. Every step of the splash's exit goes
 * through this, so a native callback that never fires can't leave the splash covering the app.
 */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T,
): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

/** A screen registers where its logo sits (window coordinates) so the splash emblem can fly into it. */
export function registerSplashTarget(
  measure: () => Promise<Rect | null>,
  backdrop: SplashBackdrop = "matches",
): () => void {
  target = measure;
  targetBackdrop = backdrop;
  for (const w of [...targetWaiters]) w();
  return () => {
    if (target === measure) {
      target = null;
      targetBackdrop = "matches";
    }
  };
}

/** The registered target's backdrop (see `SplashBackdrop`). */
export function splashTargetBackdrop(): SplashBackdrop {
  return targetBackdrop;
}

/**
 * Resolves once a screen has registered a target, or after `ms`. The splash may be ready to leave in the same frame it
 * redirects, a frame or two before the next screen mounts and registers its logo.
 */
export function waitForSplashTarget(ms: number): Promise<void> {
  if (target) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      targetWaiters.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    targetWaiters.add(done);
  });
}

/** The registered logo's frame, or null if there is none or it doesn't answer within `timeoutMs`. */
export function measureSplashTarget(timeoutMs = 120): Promise<Rect | null> {
  const measure = target;
  if (!measure) return Promise.resolve(null);
  return withTimeout(
    measure().then((rect) => (rect && rect.width > 0 ? rect : null)),
    timeoutMs,
    null,
  );
}

export type SplashExitPlan = "flight" | "zoom" | "fade";

/** Fly into the next screen's logo when it has one; otherwise zoom through; under Reduce motion, just fade. */
export function splashExitPlan({
  target: rect,
  reduceMotion,
}: {
  target: Rect | null;
  reduceMotion: boolean;
}): SplashExitPlan {
  if (reduceMotion) return "fade";
  return rect ? "flight" : "zoom";
}

/**
 * The transform [translateX dx, translateY dy, scale] that carries the emblem onto the target logo: its centre onto the
 * target's centre and its width to the target's width. `pivot` is the point the layer scales about (its own centre,
 * React Native's default); the shift compensates for it, so no custom transform origin is needed:
 * p' = pivot + d + scale · (p − pivot).
 */
export function splashFlight(
  from: { cx: number; cy: number; width: number },
  to: Rect,
  pivot: { x: number; y: number },
): { dx: number; dy: number; scale: number } {
  const scale = to.width / from.width;
  const tx = to.x + to.width / 2;
  const ty = to.y + to.height / 2;
  return {
    dx: tx - pivot.x - scale * (from.cx - pivot.x),
    dy: ty - pivot.y - scale * (from.cy - pivot.y),
    scale,
  };
}

export function resetSplashHandoffForTests(): void {
  state = "none";
  listeners.clear();
  target = null;
  targetBackdrop = "matches";
  targetWaiters.clear();
}
