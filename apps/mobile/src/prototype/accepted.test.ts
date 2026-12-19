import { ErrandStatus } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { acceptedJob, startJobs } from "./accepted";

const job = (id: string) => ({ id, status: ErrandStatus.AwaitingConfirm, confirmExpiresAt: "2026-12-19T04:00:00Z" });

describe("prototype accept hand-over (Home → Jobs)", () => {
  it("turns a pick into a confirmed job with no countdown", () => {
    expect(acceptedJob(job("a"))).toMatchObject({ id: "a", status: ErrandStatus.Confirmed, confirmExpiresAt: null });
  });

  it("starts Jobs with the job accepted on Home already in progress, and not offered again", () => {
    const { incoming, active } = startJobs([job("a"), job("b")], "a");
    expect(incoming.map((j) => j.id)).toEqual(["b"]);
    expect(active).toEqual([expect.objectContaining({ id: "a", status: ErrandStatus.Confirmed })]);
  });

  it("starts Jobs with every sample offered when nothing was accepted", () => {
    const { incoming, active } = startJobs([job("a"), job("b")], undefined);
    expect(incoming).toHaveLength(2);
    expect(active).toEqual([]);
  });
});
