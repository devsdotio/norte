import { beforeEach, describe, expect, it, vi } from "vitest";

// Retaken or refused job photos are removed once the real one is recorded (20251224090000), and a retried chat
// send doesn't upload its photo again.
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-image-picker", () => ({}));
vi.mock("./kyc-upload", () => ({
  readFileAsArrayBuffer: vi.fn(async () => new ArrayBuffer(4)),
  resolveKycMime: (_uri: string, mime?: string | null) => mime ?? "image/jpeg",
}));
vi.mock("./photo-prep", () => ({ preparePhotoForUpload: vi.fn() }));
const db = vi.hoisted(() => ({
  upload: vi.fn(),
  remove: vi.fn(),
  rpc: vi.fn(),
  proofRow: null as { storage_path: string; created_at: string } | null,
}));
vi.mock("./supabase", () => {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: db.proofRow, error: null }),
  };
  return {
    supabase: {
      storage: { from: (bucket: string) => ({ upload: (...a: unknown[]) => db.upload(bucket, ...a), remove: (p: string[]) => db.remove(bucket, p) }) },
      rpc: db.rpc,
      from: () => query,
    },
  };
});
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/chat", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

const { takeLeftovers, uploadOnce } = await import("./upload-once");
const { submitErrandReceipt } = await import("./errand-receipts");
const { submitDropoffProof } = await import("./job-proofs");
const { sendChatMessage } = await import("./errand-chat");

const ok = async () => ({});

describe("takeLeftovers", () => {
  it("returns the errand's other uploads in that bucket, not the kept one, and forgets them all", async () => {
    let n = 0;
    const up = (fileUri: string, errandId = "e-t", bucket = "b") =>
      uploadOnce({ bucket, errandId, fileUri, newPath: () => `${errandId}/p${++n}.jpg`, upload: ok });
    await up("file:///1.jpg");
    await up("file:///2.jpg");
    await up("file:///3.jpg", "e-other");
    await up("file:///4.jpg", "e-t", "other-bucket");

    expect(takeLeftovers("b", "e-t", "e-t/p2.jpg")).toEqual(["e-t/p1.jpg"]);
    expect(takeLeftovers("b", "e-t", "e-t/p2.jpg")).toEqual([]);
    expect(takeLeftovers("b", "e-other", "x")).toEqual(["e-other/p3.jpg"]);
  });
});

describe("job photo leftovers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.remove.mockResolvedValue({ error: null });
    db.upload.mockResolvedValue({ error: null });
    db.proofRow = null;
  });

  it("removes a refused receipt photo the rider retook, once the new one is recorded", async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: "over_budget_needs_approval" } });
    await submitErrandReceipt({ errandId: "e-r", fileUri: "file:///first.jpg", mimeType: "image/jpeg", goodsTotalCentavos: 50000 });
    const firstPath = db.upload.mock.calls[0]![1] as string;

    db.rpc.mockResolvedValueOnce({ data: { id: "e-r", status: "in_transit" }, error: null });
    const result = await submitErrandReceipt({ errandId: "e-r", fileUri: "file:///second.jpg", mimeType: "image/jpeg", goodsTotalCentavos: 40000 });
    const secondPath = db.upload.mock.calls[1]![1] as string;

    expect(result.errand?.status).toBe("in_transit");
    expect(db.remove).toHaveBeenCalledTimes(1);
    expect(db.remove).toHaveBeenCalledWith("errand-receipts", [firstPath]);
    expect(firstPath).not.toBe(secondPath);
  });

  it("removes nothing when the first receipt photo is recorded", async () => {
    db.rpc.mockResolvedValueOnce({ data: { id: "e-one", status: "in_transit" }, error: null });
    await submitErrandReceipt({ errandId: "e-one", fileUri: "file:///only.jpg", mimeType: "image/jpeg", goodsTotalCentavos: 100 });
    expect(db.remove).not.toHaveBeenCalled();
  });

  it("removes the drop-off photo a retake replaced, and never the one just recorded", async () => {
    db.proofRow = { storage_path: "e-d/dropoff-old.jpg", created_at: "2026-12-19T00:00:00Z" };
    db.rpc.mockImplementationOnce(async (_fn: string, args: { p_storage_path: string }) => ({
      data: { storage_path: args.p_storage_path, created_at: "2026-12-19T00:01:00Z" },
      error: null,
    }));
    const result = await submitDropoffProof({ errandId: "e-d", fileUri: "file:///retake.jpg", mimeType: "image/jpeg" });

    expect(result.proof?.storagePath).toMatch(/^e-d\/dropoff-/);
    expect(db.remove).toHaveBeenCalledWith("job-proofs", ["e-d/dropoff-old.jpg"]);
    expect(db.remove.mock.calls[0]![1]).not.toContain(result.proof?.storagePath);
  });

  it("keeps everything when the drop-off photo isn't recorded", async () => {
    db.proofRow = { storage_path: "e-f/dropoff-old.jpg", created_at: "2026-12-19T00:00:00Z" };
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: "errand not in transit" } });
    const result = await submitDropoffProof({ errandId: "e-f", fileUri: "file:///x.jpg", mimeType: "image/jpeg" });
    expect(result.error).toBeTruthy();
    expect(db.remove).not.toHaveBeenCalled();
  });
});

describe("chat photo retries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.upload.mockResolvedValue({ error: null });
  });

  it("uploads the photo once when a failed send is retried", async () => {
    const send = { errandId: "e-c", userId: "u1", clientId: "c-1", text: null, photo: { uri: "file:///p.jpg", mimeType: "image/jpeg" } };
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: "network request failed" } });
    expect((await sendChatMessage(send)).error).toBeTruthy();
    db.rpc.mockResolvedValueOnce({
      data: { id: 1, errand_id: "e-c", sender_id: "u1", client_id: "c-1", body: null, photo_path: "e-c/c-1.jpg", created_at: "2026-12-19T00:00:00Z" },
      error: null,
    });
    await sendChatMessage(send);

    expect(db.upload).toHaveBeenCalledTimes(1);
    expect(db.rpc).toHaveBeenLastCalledWith("send_errand_message", expect.objectContaining({ p_photo_path: "e-c/c-1.jpg" }));
  });

  it("tries the upload again when it failed", async () => {
    const send = { errandId: "e-c2", userId: "u1", clientId: "c-2", text: null, photo: { uri: "file:///p.jpg", mimeType: "image/jpeg" } };
    db.upload.mockResolvedValueOnce({ error: { message: "network request failed" } });
    expect((await sendChatMessage(send)).error).toBeTruthy();
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: "x" } });
    await sendChatMessage(send);
    expect(db.upload).toHaveBeenCalledTimes(2);
  });
});
