/** Search over a loaded admin list (`?q=`). Pure, so it's unit-tested (list-search.test.ts). */

/** A single trimmed query value; "" when missing or repeated. */
export function queryParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Digits without the country code or leading zero, so 0917…, 63917… and +63 917… compare equal. */
function phoneDigits(text: string): string {
  return text.replace(/\D/g, "").replace(/^(?:63|0)/, "");
}

/** Whether any field contains the query: text ignores case, a phone number ignores its format. */
export function matchesQuery(query: string, fields: ReadonlyArray<string | null | undefined>): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  if (fields.some((field) => field?.toLowerCase().includes(needle))) return true;
  if (!/^[\d\s+()-]+$/.test(needle)) return false;
  const digits = phoneDigits(needle);
  return digits.length >= 3 && fields.some((field) => field != null && phoneDigits(field).includes(digits));
}
