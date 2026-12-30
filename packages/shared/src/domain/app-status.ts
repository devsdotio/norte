/**
 * App status: a minimum supported app version and an optional outage or info notice, read from a source outside
 * Supabase (Vercel Global Config through the admin route `/api/app-status`), so it still answers while Supabase is
 * down. Design: `docs/superpowers/specs/2026-12-29-app-status-design.md`.
 *
 * Everything here is lenient on purpose: whatever the dashboard holds, a value that doesn't parse is dropped, so a
 * typo can never lock anyone out of the app.
 */
import { PHASE1_BOGO } from "../config/pilot-bogo";
import type { AppSide } from "./app-side";

export type AppNoticeLevel = "outage" | "info";

export interface AppNotice {
  level: AppNoticeLevel;
  message: string;
  /** Shown to riders instead of `message` when set. */
  riderMessage: string | null;
}

export interface AppStatus {
  minAppVersion: string | null;
  notice: AppNotice | null;
}

export const EMPTY_APP_STATUS: AppStatus = Object.freeze({ minAppVersion: null, notice: null }) as AppStatus;

const VERSION_RE = /^\d+\.\d+\.\d+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, PHASE1_BOGO.appStatusNoticeMaxChars);
}

function parseNotice(value: unknown): AppNotice | null {
  if (!isRecord(value)) return null;
  const level = value.level;
  if (level !== "outage" && level !== "info") return null;
  const message = cleanText(value.message);
  if (!message) return null;
  return { level, message, riderMessage: cleanText(value.riderMessage) };
}

export function parseAppStatus(value: unknown): AppStatus {
  if (!isRecord(value)) return { ...EMPTY_APP_STATUS };
  const min = value.minAppVersion;
  return {
    minAppVersion: typeof min === "string" && VERSION_RE.test(min) ? min : null,
    notice: parseNotice(value.notice),
  };
}

/** Compares two `x.y.z` versions number by number. */
export function compareAppVersions(a: string, b: string): -1 | 0 | 1 {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

export function appStatusVerdict(
  status: AppStatus,
  appVersion: string | null,
  side: AppSide | null,
): { mustUpdate: boolean; notice: { level: AppNoticeLevel; message: string } | null } {
  const mustUpdate =
    status.minAppVersion !== null &&
    appVersion !== null &&
    VERSION_RE.test(appVersion) &&
    compareAppVersions(appVersion, status.minAppVersion) < 0;
  const n = status.notice;
  const notice = n
    ? { level: n.level, message: side === "rider" && n.riderMessage ? n.riderMessage : n.message }
    : null;
  return { mustUpdate, notice };
}
