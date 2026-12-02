/**
 * UI prototype mode: every data call in src/lib answers from a local,
 * in-memory store (src/prototype/backend.ts) instead of Supabase. No OTP is
 * sent and nothing leaves the device, but screens still validate input and
 * move through the real flow.
 *
 * - Development builds (`__DEV__`): ON by default — the app is a mock-up
 *   until the backend work starts. Set EXPO_PUBLIC_PROTOTYPE=0 to talk to the
 *   real Supabase project (see the `live:*` scripts in package.json).
 * - Production builds: always OFF, whatever the env says.
 */
export const PROTOTYPE_MODE: boolean =
  typeof __DEV__ !== "undefined" && __DEV__ && process.env.EXPO_PUBLIC_PROTOTYPE !== "0";

/** Small pause so loading states are visible, like a real network call. */
export function protoDelay(ms = 450): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
