/**
 * Returns `next` only when it is a same-site path, otherwise "/".
 * Rejects protocol-relative ("//evil.com") and backslash ("/\evil.com")
 * forms, which browsers treat as off-site.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/")) return "/";
  if (next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
