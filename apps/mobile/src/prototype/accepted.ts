import { ErrandStatus } from "@norte/shared";

/**
 * The prototype's Home and Jobs screens are separate pages with their own sample data. When a pick is accepted on
 * Home, Jobs opens with `?accepted=<id>` and starts from that job in progress, as the live app does after
 * `rider_accept_errand`.
 */
type Pick = { id: string; status: string; confirmExpiresAt: string | null };

/** A pick once the rider accepts it: confirmed, no countdown. */
export function acceptedJob<T extends Pick>(job: T): T {
  return { ...job, status: ErrandStatus.Confirmed, confirmExpiresAt: null };
}

/** Jobs' starting lists: the job accepted on Home (if any) in progress, the other samples still offered. */
export function startJobs<T extends Pick>(samples: readonly T[], acceptedId: string | undefined) {
  const accepted = acceptedId ? samples.find((j) => j.id === acceptedId) : undefined;
  return {
    incoming: samples.filter((j) => j.id !== accepted?.id),
    active: accepted ? [acceptedJob(accepted)] : [],
  };
}
