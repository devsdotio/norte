import { useCallback, useRef, useState } from "react";

import { PAST_JOBS_PAGE, fetchPastJobs, type PastJob } from "@/lib/rider-earnings";

/** The rider's delivered jobs, 20 at a time. `reload` starts over; `loadMore` adds the next page. */
export function usePastJobs(userId: string | undefined) {
  const [jobs, setJobs] = useState<PastJob[] | null>(null);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);

  const read = useCallback(
    async (before?: string) => {
      if (!userId) return;
      const mine = ++run.current;
      setLoading(true);
      const result = await fetchPastJobs(userId, before);
      if (mine !== run.current) return;
      setLoading(false);
      setError(result.error ?? null);
      const page = result.jobs;
      if (!page) return;
      setMore(page.length === PAST_JOBS_PAGE);
      setJobs((prev) => (before ? [...(prev ?? []), ...page] : page));
    },
    [userId],
  );

  const reload = useCallback(() => read(), [read]);
  const last = jobs?.[jobs.length - 1]?.createdAt;
  const loadMore = useCallback(() => {
    if (!loading && last) void read(last);
  }, [loading, last, read]);

  return { jobs, more, loading, error, reload, loadMore };
}
