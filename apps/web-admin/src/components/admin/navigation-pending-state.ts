/** Pages kept in the browser arrive sooner than this, so they never flash a skeleton. */
export const SKELETON_DELAY_MS = 180;

/** After this long, stop animating the shimmer and offer a manual retry. */
export const STALL_TIMEOUT_MS = 8000;

export type PendingTimerStage = "bar" | "skeleton" | "stalled";
export type PendingPhase = "idle" | PendingTimerStage;

export function pathOf(href: string): string {
  return href.split("?")[0] ?? href;
}

export function normalizeHref(pathname: string, search: string): string {
  const clean = search.startsWith("?") ? search.slice(1) : search;
  return clean ? `${pathname}?${clean}` : pathname;
}

/**
 * Checks whether the mounted route/query satisfies a pending navigation target.
 * Same-URL refreshes wait for React's transition (`isPending`) to finish instead
 * of clearing immediately against the already-mounted URL.
 */
export function isTargetArrived(
  target: { href: string; isRefresh: boolean },
  arrivedHref: string,
): boolean {
  if (target.isRefresh) return false;
  if (arrivedHref === target.href) return true;
  if (pathOf(arrivedHref) !== pathOf(target.href)) return false;
  return !target.href.includes("?");
}

/**
 * Maps pending navigation state and timer stage to the visible loading UI phase.
 * Same-page searches/filters only show the slim top bar (never a full-page skeleton).
 */
export function derivePendingPhase(input: {
  pendingHref: string | null;
  currentPath: string;
  timerStage: PendingTimerStage;
}): PendingPhase {
  if (!input.pendingHref) return "idle";
  const pendingPath = pathOf(input.pendingHref);
  if (pendingPath === input.currentPath) {
    return input.timerStage === "stalled" ? "stalled" : "bar";
  }
  return input.timerStage;
}
