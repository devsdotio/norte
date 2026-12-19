import { secondsLeft } from "./catalog";

type Pick = { id: string; confirmExpiresAt: string | null };

/** Picks the rider can still accept, the one with the least time left first. */
export function openPicks<T extends Pick>(incoming: readonly T[] | null, nowMs: number): T[] {
  const left = (pick: T) => secondsLeft(pick.confirmExpiresAt, nowMs) ?? Number.POSITIVE_INFINITY;
  return (incoming ?? []).filter((pick) => left(pick) > 0).sort((a, b) => (left(a) === left(b) ? 0 : left(a) - left(b)));
}

export type HomeState<T> =
  | { kind: "loading" }
  | { kind: "pick"; job: T }
  | { kind: "job"; job: T }
  | { kind: "waiting" }
  | { kind: "offline" };

/**
 * The one thing rider Home shows (F5.7): the job in hand (one job at a time: the server allows one open errand per
 * rider, and a pick can't be accepted until it's done), else a new pick (it has a countdown), else waiting or
 * offline. `incoming` and `online` are null until first read.
 */
export function homeState<T extends Pick>(input: {
  incoming: readonly T[] | null;
  active: readonly T[];
  online: boolean | null;
  nowMs: number;
}): HomeState<T> {
  const job = input.active[0];
  if (job) return { kind: "job", job };
  const pick = openPicks(input.incoming, input.nowMs)[0];
  if (pick) return { kind: "pick", job: pick };
  if (input.incoming == null || input.online == null) return { kind: "loading" };
  return { kind: input.online ? "waiting" : "offline" };
}
