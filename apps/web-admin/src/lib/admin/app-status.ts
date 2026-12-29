import { EMPTY_APP_STATUS, parseAppStatus, type AppStatus } from "@norte/shared";

/**
 * Reads the app status (minimum app version + outage notice) for `/api/app-status`. Public by design: no
 * `assertAdmin()` and no Supabase, because phones read it while signed out and while Supabase may be down. The
 * values are public by nature and hold no personal data. Design: docs/superpowers/specs/2026-12-29-app-status-design.md.
 */
export async function readAppStatus(read: () => Promise<unknown>): Promise<{ status: AppStatus; ok: boolean }> {
  try {
    return { status: parseAppStatus(await read()), ok: true };
  } catch {
    return { status: { ...EMPTY_APP_STATUS }, ok: false };
  }
}
