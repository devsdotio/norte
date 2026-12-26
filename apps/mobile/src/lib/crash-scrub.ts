/**
 * Crash reports (Sentry, ADR-058) must never carry a person's phone, location, email or a sign-in token. These
 * helpers strip them from everything a report holds: the error text, breadcrumbs (console lines, taps, network
 * calls) and the URLs of traced requests. Pure functions, so they are tested without the SDK.
 *
 * Query strings are dropped whole: Supabase REST filters carry values (`phone=eq.639…`, ids, coordinates).
 */

const REDACTED = "[redacted]";

const PATTERNS: RegExp[] = [
  // JWTs (Supabase access tokens) and bearer headers.
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  // Email addresses.
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  // Philippine mobiles: 09XXXXXXXXX, +639XXXXXXXXX, 639XXXXXXXXX, with optional spaces or dashes.
  /(?:\+?63|0)[\s-]?9\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/g,
  // Coordinates: a decimal with 4+ places (GPS precision), e.g. 11.0513, 124.0099.
  /-?\b\d{1,3}\.\d{4,}\b/g,
];

/** Replaces phones, emails, tokens and coordinates in free text. */
export function scrubText(text: string): string {
  let out = text;
  for (const p of PATTERNS) out = out.replace(p, REDACTED);
  return out;
}

/** Keeps a URL's origin and path (scrubbed); drops its query string and fragment. */
export function scrubUrl(url: string): string {
  const cut = url.search(/[?#]/);
  return scrubText(cut === -1 ? url : url.slice(0, cut));
}

/** Deep copy with every string scrubbed; keys named like personal fields are replaced outright. */
export function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return looksLikeUrl(value) ? scrubUrl(value) : scrubText(value);
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = PERSONAL_KEY.test(k) ? REDACTED : scrubValue(v, depth + 1);
  }
  return out;
}

const PERSONAL_KEY =
  /^(phone|phone_number|email|name|full_name|display_name|address|lat|lng|latitude|longitude|location|coords|password|pin|otp|token|access_token|refresh_token|authorization|cookie|body|data)$/i;

function looksLikeUrl(s: string): boolean {
  return /^https?:\/\//i.test(s);
}

/** The parts of a Sentry event this app fills in; the SDK's Event type is wider and stays compatible. */
export type ScrubbableEvent = {
  message?: string;
  user?: unknown;
  request?: { url?: string; query_string?: unknown; data?: unknown; headers?: unknown; cookies?: unknown };
  exception?: { values?: { value?: string }[] };
  breadcrumbs?: ScrubbableBreadcrumb[];
  extra?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
  spans?: { description?: string; data?: Record<string, unknown> }[];
  transaction?: string;
};

export type ScrubbableBreadcrumb = { message?: string; data?: Record<string, unknown> };

export function scrubBreadcrumb<T extends ScrubbableBreadcrumb>(crumb: T): T {
  return {
    ...crumb,
    ...(crumb.message !== undefined ? { message: scrubText(crumb.message) } : {}),
    ...(crumb.data !== undefined ? { data: scrubValue(crumb.data) as Record<string, unknown> } : {}),
  };
}

export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  const out: T = { ...event };
  // No user at all: crash reports aren't tied to a person.
  delete out.user;
  if (out.message !== undefined) out.message = scrubText(out.message);
  if (out.transaction !== undefined) out.transaction = scrubUrl(out.transaction);
  if (out.request) out.request = out.request.url ? { url: scrubUrl(out.request.url) } : {};
  if (out.exception?.values) {
    out.exception = {
      ...out.exception,
      values: out.exception.values.map((v) => (v.value !== undefined ? { ...v, value: scrubText(v.value) } : v)),
    };
  }
  if (out.breadcrumbs) out.breadcrumbs = out.breadcrumbs.map(scrubBreadcrumb);
  if (out.extra) out.extra = scrubValue(out.extra) as Record<string, unknown>;
  if (out.contexts) out.contexts = scrubContexts(out.contexts);
  if (out.spans) {
    out.spans = out.spans.map((s) => ({
      ...s,
      ...(s.description !== undefined ? { description: scrubUrl(scrubText(s.description)) } : {}),
      ...(s.data !== undefined ? { data: scrubValue(s.data) as Record<string, unknown> } : {}),
    }));
  }
  return out;
}

/** Device/OS/app contexts are needed to read a crash; only free text in them is scrubbed. */
function scrubContexts(contexts: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(contexts)) {
    if (k === "device" || k === "os" || k === "app" || k === "runtime" || k === "trace") {
      out[k] = v;
      continue;
    }
    out[k] = scrubValue(v);
  }
  return out;
}
