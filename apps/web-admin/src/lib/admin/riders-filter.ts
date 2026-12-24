/*
 * The Riders page's search, KYC filter and page, read from the URL. Pure, so it is unit-tested
 * (riders-filter.test.ts). Anything unexpected is dropped, never passed to a query.
 *
 * The page used to show the newest 100 riders with no search, so rider 101 could not be found at all.
 */
import { KycStatus } from "@norte/shared";

export const RIDERS_PER_PAGE = 50;
const MAX_PAGE = 1000;
const MAX_QUERY = 60;

export type RidersFilter = {
  /** Part of a name or phone number. */
  q: string | null;
  status: KycStatus | null;
  page: number;
};

type Params = { q?: string | string[]; status?: string | string[]; page?: string | string[] };

const KYC_STATUSES = Object.values(KycStatus) as string[];

function isKycStatus(value: string): value is KycStatus {
  return KYC_STATUSES.includes(value);
}

export function parseRidersFilter(params: Params): RidersFilter {
  // Only letters, digits, spaces and . ' - + survive: , ( ) * % \ : " would change the meaning of the filter.
  const raw = typeof params.q === "string" ? params.q : "";
  const q = raw
    .replace(/[^\p{L}\p{N} .'+-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY);
  const status = typeof params.status === "string" && isKycStatus(params.status) ? params.status : null;
  const pageText = typeof params.page === "string" ? params.page : "";
  const page = /^\d{1,9}$/.test(pageText) ? Math.min(Math.max(Number(pageText), 1), MAX_PAGE) : 1;
  return { q: q || null, status, page };
}

/**
 * A PostgREST `or` filter on the rider's profile: the name contains the text, or the phone contains it. A phone typed
 * as 0917…, +63 917… or 63917… is cut to its national digits, so it matches however the number is stored.
 */
export function riderSearchOr(q: string): string {
  const digits = q.replace(/[\s+-]/g, "");
  const phone = /^\d+$/.test(digits) ? digits.replace(/^(63|0)/, "") : q;
  return `display_name.ilike.*${q}*,phone.ilike.*${phone}*`;
}

export type PageWindow = {
  page: number;
  /** Row range for `.range(from, to)`, inclusive. */
  from: number;
  to: number;
  lastPage: number;
  hasPrev: boolean;
  hasNext: boolean;
};

/** Which rows `page` holds when `total` rows match; a page past the end becomes the last one. */
export function pageWindow(page: number, total: number, size = RIDERS_PER_PAGE): PageWindow {
  const lastPage = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(page, 1), lastPage);
  const from = (current - 1) * size;
  return { page: current, from, to: from + size - 1, lastPage, hasPrev: current > 1, hasNext: current < lastPage };
}

export function ridersHref(filter: RidersFilter): string {
  const params = new URLSearchParams();
  if (filter.q) params.set("q", filter.q);
  if (filter.status) params.set("status", filter.status);
  if (filter.page > 1) params.set("page", String(filter.page));
  const query = params.toString();
  return query ? `/riders?${query}` : "/riders";
}
