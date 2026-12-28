/**
 * F6.3 — PayMongo sends a rider back to `/pay/return` after GCash checkout; this page sends them on into the app.
 * The link it builds is a fixed `norte://credit`, plus the top-up id only when it is a canonical UUID. Anything else
 * in the query (other params, repeated `topup`, `javascript:`, encoded tricks) is dropped, so the page can't be used
 * to send someone to a link of an attacker's choosing.
 */
export const PAY_RETURN_PATH = "/pay/return";

const APP_CREDIT_URL = "norte://credit";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function appReturnUrl(params: URLSearchParams): string {
  const topups = params.getAll("topup");
  if (topups.length !== 1) return APP_CREDIT_URL;
  const topup = topups[0] ?? "";
  if (!UUID.test(topup)) return APP_CREDIT_URL;
  return `${APP_CREDIT_URL}?topup=${topup.toLowerCase()}`;
}

/** Next's `searchParams` object → URLSearchParams, keeping repeated keys so `appReturnUrl` can refuse them. */
export function toSearchParams(record: Record<string, string | string[] | undefined>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(record)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      params.append(key, item);
    }
  }
  return params;
}

/** The return page needs no session: exactly this path, not `/pay/return-anything` or `/pay/return/x`. */
export function isPayReturnPath(pathname: string): boolean {
  return pathname === PAY_RETURN_PATH;
}
