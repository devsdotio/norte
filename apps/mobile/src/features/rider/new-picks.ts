/**
 * The picks in `jobs` this screen hasn't alerted for yet, in order. Marks them
 * as seen, so each pick buzzes the phone once (F5.6 `usePickAlert`).
 */
export function takeNewPicks<T extends { id: string }>(seen: Set<string>, jobs: readonly T[]): T[] {
  const fresh: T[] = [];
  for (const job of jobs) {
    if (seen.has(job.id)) continue;
    seen.add(job.id);
    fresh.push(job);
  }
  return fresh;
}
