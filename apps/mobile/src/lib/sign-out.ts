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
  let online: boolean;
  try {
    online = await deps.isOnlineRider();
  } catch {
    online = true;
  }
  if (online) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, options.timeoutMs ?? GO_OFFLINE_TIMEOUT_MS);
    });
    try {
      await Promise.race([deps.goOffline().catch(() => undefined), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
  await deps.unregisterPush();
  return deps.signOut();
}
