export type NetworkErrorClass = "offline" | "timeout" | "server" | "other";

/** Shown to customers and riders when the phone can't reach Norte. */
export const NO_CONNECTION_MESSAGE = "No connection. Check your signal and try again.";

const OFFLINE = /network request failed|failed to fetch|fetch failed|load failed/i;
const TIMEOUT = /timed out|timeout/i;

/** Sorts a thrown value into what the person can do about it: offline, timeout, server, other. */
export function classifyNetworkError(error: unknown): NetworkErrorClass {
  if (error == null) return "other";
  const obj = typeof error === "object" ? (error as Record<string, unknown>) : {};
  const message =
    typeof error === "string" ? error : typeof obj.message === "string" ? obj.message : "";

  if (obj.name === "AbortError" || TIMEOUT.test(message)) return "timeout";
  if (OFFLINE.test(message)) return "offline";

  const status = Number(obj.status);
  if (Number.isFinite(status) && status >= 500) return "server";
  const code = typeof obj.code === "string" ? obj.code : "";
  if (/^(PGRST5\d\d|5\d\d)$/.test(code)) return "server";
  return "other";
}
