/**
 * Returns `next` only when it is a same-site path, otherwise "/".
 * Rejects protocol-relative ("//evil.com") and backslash ("/\evil.com") forms, and any control character:
 * browsers drop tabs and newlines from URLs, so "/\t/evil.com" would become "//evil.com" (audit 2026-12-21).
 * The path is then parsed against a fixed origin and must stay on it.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/")) return "/";
  if (/[\u0000-\u001f\u007f]/.test(next)) return "/";
  if (next.startsWith("//") || next.startsWith("/\\")) return "/";
  const base = "http://same-site.invalid";
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return "/";
  }
  if (url.origin !== base) return "/";
  return url.pathname + url.search + url.hash;
}
