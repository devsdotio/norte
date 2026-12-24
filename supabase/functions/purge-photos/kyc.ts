/**
 * The KYC purge (F1.16, ADR-055): POST {"job":"kyc"} to purge-photos, sent daily by pg_cron through
 * `kyc_purge_dispatch()` (20260108090000) with the same bearer as the order-photo purge.
 *
 * Each round asks `kyc_purge_candidates(50)` which riders are due (deleted 12+ months ago, or suspended / rejected
 * with no KYC change for 12 months). For each rider, `kyc_purge_begin(rider)` re-checks under a lock, freezes their
 * KYC (no status change or KYC save for 15 minutes) and returns the files in their folder at that moment; this removes
 * them through the Storage API, then `kyc_purge_finish(rider)` refuses while a file is still in the folder
 * ('files_left') and deletes the ID, vehicle and document rows ('purged').
 * Files first, rows second: if a run stops halfway, the rows still point at the rider and the next night finishes.
 *
 * Only deletes paths inside the rider's own folder (`{rider_id}/…`): a row that says otherwise skips that rider.
 * Logs counts only: never names, ids, paths, tokens or keys.
 */

import { call, type PurgeDeps } from "./http.ts";

export const KYC_BUCKET = "kyc-documents";
export const KYC_BATCH = 50;
export const KYC_MAX_ROUNDS = 10;
const TAG = "[purge-photos:kyc]";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type KycPurgeResult = { ok: boolean; purged: number; skipped: number; rounds: number; done: boolean };

function readRiders(body: unknown): string[] | null {
  if (!Array.isArray(body)) return null;
  const out: string[] = [];
  for (const row of body) {
    if (!row || typeof row !== "object") return null;
    const { rider_id } = row as Record<string, unknown>;
    if (typeof rider_id !== "string" || !UUID.test(rider_id)) return null;
    out.push(rider_id);
  }
  return out;
}

/** kyc_purge_begin's answer: the rider's files, or null when they are no longer due. undefined = unreadable. */
function readPaths(body: unknown): string[] | null | undefined {
  if (body === null) return null;
  if (!Array.isArray(body) || !body.every((p) => typeof p === "string")) return undefined;
  return body as string[];
}

/** The KYC purge. Never throws; logs one summary line however it ends. */
export async function runKycPurge(deps: PurgeDeps): Promise<KycPurgeResult> {
  const base = deps.env.supabaseUrl!.replace(/\/+$/, "");
  let purged = 0;
  let skipped = 0;
  let rounds = 0;
  let done = false;
  const end = (ok: boolean): KycPurgeResult => {
    deps.log(`${TAG} ${ok ? "finished" : "stopped"}: purged ${purged}, skipped ${skipped}, ${rounds} round(s)`);
    return { ok, purged, skipped, rounds, done };
  };

  while (rounds < KYC_MAX_ROUNDS) {
    rounds++;
    const listed = await call(deps, `${base}/rest/v1/rpc/kyc_purge_candidates`, {
      method: "POST",
      body: { p_limit: KYC_BATCH },
    });
    const riders = listed.ok ? readRiders(listed.body) : null;
    if (!riders) {
      deps.log(`${TAG} listing failed: ${listed.status}`);
      return end(false);
    }
    if (riders.length === 0) {
      done = true;
      break;
    }

    let roundPurged = 0;
    for (const riderId of riders) {
      const begun = await call(deps, `${base}/rest/v1/rpc/kyc_purge_begin`, {
        method: "POST",
        body: { p_rider_id: riderId },
      });
      const paths = begun.ok ? readPaths(begun.body) : undefined;
      if (paths === undefined) {
        deps.log(`${TAG} begin failed: ${begun.status}`);
        skipped++;
        continue;
      }
      if (paths === null) {
        skipped++; // no longer due (status changed since listing)
        continue;
      }
      if (paths.some((p) => !p.startsWith(`${riderId}/`) || p.includes(".."))) {
        deps.log(`${TAG} a listed file is outside the rider's folder; rider skipped`);
        skipped++;
        continue;
      }
      if (paths.length > 0) {
        const removed = await call(deps, `${base}/storage/v1/object/${KYC_BUCKET}`, {
          method: "DELETE",
          body: { prefixes: paths },
        });
        if (!removed.ok) {
          deps.log(`${TAG} delete failed: ${removed.status}`);
          skipped++;
          continue;
        }
      }
      const finished = await call(deps, `${base}/rest/v1/rpc/kyc_purge_finish`, {
        method: "POST",
        body: { p_rider_id: riderId },
      });
      if (finished.ok && finished.body === "purged") {
        roundPurged++;
      } else {
        deps.log(`${TAG} finish answered ${finished.status} ${typeof finished.body === "string" ? finished.body : ""}`.trim());
        skipped++;
      }
    }
    purged += roundPurged;

    // Nobody purged this round: the same riders would be listed again. Next night instead of looping.
    if (roundPurged === 0) break;
    if (riders.length < KYC_BATCH) {
      done = true;
      break;
    }
  }
  return end(true);
}
