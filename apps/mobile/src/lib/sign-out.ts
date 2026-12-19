export type SignOutDeps = {
  /** The account is a rider who is online. A read that fails is treated as "maybe": go-offline is tried once. */
  isOnlineRider(): Promise<boolean>;
  goOffline(): Promise<{ error?: string }>;
  unregisterPush(): Promise<void>;
  /** Supabase sign-out with this scope: `global` (every device, needs the server) or `local` (this phone). */
  signOut(scope: SignOutScope): Promise<{ error?: unknown }>;
  /** The error is "no signal" (the request never reached the server), not a refusal. */
  isNetworkError?(error: unknown): boolean;
};

export type SignOutScope = "global" | "local";

/** Longest a hanging go-offline may hold up sign-out. */
const GO_OFFLINE_TIMEOUT_MS = 4000;

/**
 * Sign-out order (F1.13): take an online rider offline (the push token is still there, the session still valid),
 * stop this phone's pushes, then sign out. Going offline is tried once and its failure or slowness never blocks
 * the sign-out.
 *
 * Without signal the phone is still signed out: a `global` sign-out that can't reach the server falls back to
 * `local`, which removes this phone's session before its request. Other devices stay signed in, and the server
 * revoke that failed only means this session's refresh token lives on until it expires.
 */
export async function signOutSteps(
  deps: SignOutDeps,
  options: { timeoutMs?: number; scope?: SignOutScope } = {},
): Promise<{ error?: unknown }> {
  const timeoutMs = options.timeoutMs ?? GO_OFFLINE_TIMEOUT_MS;
  const scope = options.scope ?? "global";
  const isNetworkError = (error: unknown) => error != null && (deps.isNetworkError?.(error) ?? false);
  // A failed, slow or unreadable presence read means "unknown": go-offline is tried once anyway.
  const online = await bounded(deps.isOnlineRider(), timeoutMs, true);
  if (online) await bounded(deps.goOffline(), timeoutMs, undefined);
  await deps.unregisterPush();
  let result = await deps.signOut(scope);
  if (scope === "global" && isNetworkError(result.error)) result = await deps.signOut("local");
  // Only a local sign-out gets here with a network error, and it removed the session before sending.
  return isNetworkError(result.error) ? {} : result;
}

/** The promise's value, or `fallback` when it rejects or takes longer than `ms`. */
async function bounded<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  try {
    return await Promise.race([work.catch(() => fallback), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
