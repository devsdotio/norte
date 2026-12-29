import { EMPTY_APP_STATUS, PHASE1_BOGO, parseAppStatus, type AppStatus } from "@norte/shared";

import { PROTOTYPE_MODE } from "@/prototype/mode";

/**
 * App status (design 2026-12-29): the minimum supported app version and an optional outage / info notice, from the
 * admin route `/api/app-status`, which reads Vercel Global Config. That source is outside Supabase, so it still
 * answers while Supabase is down. Every failure answers "nothing to show": the check must never block the app.
 * Nothing is kept on the phone. The screen and banner are `components/app-status/AppStatusGate.tsx`.
 */
export const APP_STATUS_URL: string =
  process.env.EXPO_PUBLIC_APP_STATUS_URL || "https://norte-admin-weld.vercel.app/api/app-status";

let last: { at: number; status: AppStatus } | null = null;
let inFlight: Promise<AppStatus> | null = null;

/** Forgets the last answer (tests). */
export function resetAppStatusCache(): void {
  last = null;
  inFlight = null;
}

async function request(fetchImpl: typeof fetch): Promise<AppStatus> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<AppStatus>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ...EMPTY_APP_STATUS });
    }, PHASE1_BOGO.appStatusTimeoutMs);
  });
  const attempt = (async () => {
    try {
      const res = await fetchImpl(APP_STATUS_URL, {
        signal: controller.signal,
        headers: { accept: "application/json" },
      });
      if (!res.ok) return { ...EMPTY_APP_STATUS };
      return parseAppStatus(await res.json());
    } catch {
      return { ...EMPTY_APP_STATUS };
    }
  })();
  try {
    return await Promise.race([attempt, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The current app status. Asks at most once per `PHASE1_BOGO.appStatusCheckSeconds` (the last answer is reused in
 * between, a failure included) and never rejects.
 */
export async function fetchAppStatus(
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<AppStatus> {
  if (PROTOTYPE_MODE) return { ...EMPTY_APP_STATUS };
  const t = now();
  if (last && t - last.at < PHASE1_BOGO.appStatusCheckSeconds * 1000) return last.status;
  if (inFlight) return inFlight;
  inFlight = request(fetchImpl).then((status) => {
    last = { at: t, status };
    inFlight = null;
    return status;
  });
  return inFlight;
}

export interface EdgeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * The safe-area insets for the screens under a notice banner. The banner already pads for the status bar, so the
 * screens below it (whose headers pad `insets.top` again) get `top: 0`; without a banner the insets are unchanged.
 */
export function insetsUnderBanner<T extends EdgeInsets>(insets: T, bannerShown: boolean): T {
  return bannerShown ? { ...insets, top: 0 } : insets;
}
