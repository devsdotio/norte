/**
 * Constant-time secret comparison for the Edge Functions (xendit-webhook's callback token, xendit-reconcile's
 * bearer). No dependencies: tested with `pnpm test:functions`.
 */

/**
 * Equal strings → true. Both sides are hashed to 32 bytes first, so the comparison always reads 32 bytes,
 * whatever the lengths, and never returns early.
 */
export async function tokensMatch(offered: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(offered)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
