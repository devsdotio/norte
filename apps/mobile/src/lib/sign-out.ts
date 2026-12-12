export type SignOutDeps = {
  /** The account is a rider who is online. A read that fails is treated as "maybe": go-offline is tried once. */
  isOnlineRider(): Promise<boolean>;
  goOffline(): Promise<{ error?: string }>;
  unregisterPush(): Promise<void>;
  signOut(): Promise<{ error?: unknown }>;
};

/** Longest a hanging go-offline may hold up sign-out. */
const GO_OFFLINE_TIMEOUT_MS = 4000;

/**
 * Sign-out order (F1.13): take an online rider offline (the push token is still there, the session still valid),
 * stop this phone's pushes, then sign out. Going offline is tried once and its failure or slowness never blocks
 * the sign-out.
 */
export async function signOutSteps(
  deps: SignOutDeps,
  options: { timeoutMs?: number } = {},
): Promise<{ error?: unknown }> {
  const timeoutMs = options.timeoutMs ?? GO_OFFLINE_TIMEOUT_MS;
  // A failed, slow or unreadable presence read means "unknown": go-offline is tried once anyway.
  const online = await bounded(deps.isOnlineRider(), timeoutMs, true);
  if (online) await bounded(deps.goOffline(), timeoutMs, undefined);
  await deps.unregisterPush();
  return deps.signOut();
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
