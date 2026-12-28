import { beforeEach, describe, expect, it, vi } from "vitest";

// F7.4 problem reports: the app reads the customer's own report and the delivery time, and files a report through
// customer_report_problem. The window shown matches the server's 48 hours; the RPC's own sentences reach the customer.
const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), storage: { from: vi.fn() } }));
vi.mock("./supabase", () => ({ supabase: db }));
vi.mock("./kyc-upload", () => ({ readFileAsArrayBuffer: vi.fn(async () => new ArrayBuffer(4)) }));
const mode = vi.hoisted(() => ({ proto: false }));
vi.mock("@/prototype/mode", () => ({
  get PROTOTYPE_MODE() {
    return mode.proto;
  },
}));
vi.mock("@/prototype/backend", () => ({}));

const { fetchProblemReportState, mapProblemReport, problemReportState, reportProblem, uploadProblemPhoto } =
  await import("./problem-reports");

const ROW = {
  id: "r-1",
  kind: "overcharged",
  note: "Paid 50 too much",
  claimed_centavos: "5000",
  status: "resolved",
  outcome: "rider_refunded",
  refunded_centavos: 5000,
  resolution_note: "Rider paid back in cash",
  created_at: "2026-12-28T10:00:00Z",
  resolved_at: "2026-12-28T12:00:00Z",
};

/** `from(table).select().eq().maybeSingle()` answering per table. */
function tables(answers: Record<string, { data: unknown; error: unknown }>) {
  db.from.mockImplementation((table: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => answers[table] }) }),
  }));
}

describe("problem reports (F7.4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("maps a row, with bigint centavos as numbers", () => {
    expect(mapProblemReport(ROW)).toEqual({
      id: "r-1",
      kind: "overcharged",
      note: "Paid 50 too much",
      claimedCentavos: 5000,
      status: "resolved",
      outcome: "rider_refunded",
      refundedCentavos: 5000,
      resolutionNote: "Rider paid back in cash",
      createdAt: "2026-12-28T10:00:00Z",
      resolvedAt: "2026-12-28T12:00:00Z",
    });
  });

  it("offers a report for 48 hours after delivery, and not once one exists", () => {
    const base = { errandId: "e-1", status: "delivered", deliveredAt: "2026-12-28T10:00:00Z", report: null };
    const inside = problemReportState({ ...base, now: new Date("2026-12-30T09:59:00Z") });
    expect(inside).toMatchObject({ canReport: true, reportBy: "2026-12-30T10:00:00.000Z" });
    expect(problemReportState({ ...base, now: new Date("2026-12-30T10:01:00Z") }).canReport).toBe(false);
    expect(problemReportState({ ...base, report: mapProblemReport(ROW), now: new Date("2026-12-28T11:00:00Z") }).canReport).toBe(false);
  });

  it("reads the report and the delivery time; null when either read fails", async () => {
    tables({
      errand_problem_reports: { data: null, error: null },
      errand_settlements: { data: { created_at: new Date().toISOString() }, error: null },
    });
    const state = await fetchProblemReportState("e-1", "delivered");
    expect(state).toMatchObject({ errandId: "e-1", report: null, canReport: true });

    tables({
      errand_problem_reports: { data: null, error: { message: "network" } },
      errand_settlements: { data: null, error: null },
    });
    expect(await fetchProblemReportState("e-1", "delivered")).toBeNull();
  });

  it("files the report with the RPC's parameter names", async () => {
    db.rpc.mockResolvedValue({ data: { ...ROW, status: "open", outcome: null, refunded_centavos: null, resolution_note: null, resolved_at: null }, error: null });
    const result = await reportProblem({
      errandId: "e-1",
      kind: "overcharged",
      note: "Paid 50 too much",
      claimedCentavos: 5000,
      photoPaths: ["c/a.jpg"],
    });
    expect(db.rpc).toHaveBeenCalledWith("customer_report_problem", {
      p_errand_id: "e-1",
      p_kind: "overcharged",
      p_note: "Paid 50 too much",
      p_claimed_centavos: 5000,
      p_photo_paths: ["c/a.jpg"],
    });
    expect(result.report?.status).toBe("open");
  });

  it("passes the server's own sentence through", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "You already reported a problem with this errand." } });
    expect(await reportProblem({ errandId: "e-1", kind: "other", note: "Something else", claimedCentavos: null, photoPaths: [] }))
      .toEqual({ error: "You already reported a problem with this errand." });
  });

  it("treats an upload that already exists as done (a retried send)", async () => {
    const upload = vi.fn(async () => ({ error: { message: "The resource already exists" } }));
    db.storage.from.mockReturnValue({ upload });
    expect(await uploadProblemPhoto("c/a.jpg", { uri: "file:///a.jpg", mimeType: "image/jpeg" })).toEqual({ path: "c/a.jpg" });
    expect(db.storage.from).toHaveBeenCalledWith("errand-problem-photos");
  });
});
