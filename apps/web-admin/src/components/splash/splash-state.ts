/** The logo is drawn and filled by now (the `splash-*` animations in tailwind.config.ts); never cut it short. */
export const SPLASH_MIN_MS = 1300;

/** Once the page is there, slow cards may keep the splash up this long; after that their own skeletons take over. */
export const SPLASH_CONTENT_MS = 4000;

/** Still no page after this long: say so and offer a reload. */
export const SPLASH_STALL_MS = 8000;

export type SplashPhase = "loading" | "stalled" | "leaving";

export function splashPhase(input: {
  /** Since the splash came up. */
  elapsedMs: number;
  /** Since the page replaced the sign-in form; null until it does. */
  arrivedMs: number | null;
  /** The page still shows skeletons. */
  contentLoading: boolean;
}): SplashPhase {
  const { elapsedMs, arrivedMs, contentLoading } = input;
  if (arrivedMs === null) return elapsedMs >= SPLASH_STALL_MS ? "stalled" : "loading";
  if (elapsedMs < SPLASH_MIN_MS) return "loading";
  return contentLoading && arrivedMs < SPLASH_CONTENT_MS ? "loading" : "leaving";
}
