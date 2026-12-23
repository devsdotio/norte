import { beforeEach, describe, expect, it, vi } from "vitest";

// F6.3 Pay with GCash: the app starts a Xendit payment through the xendit-topup Edge Function and only reads the
// result. The Edge Function's {error} copy must reach the rider.
const db = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock("./supabase", () => ({
  supabase: { functions: { invoke: db.invoke }, rpc: db.rpc, from: db.from },
}));
const mode = vi.hoisted(() => ({ proto: false }));
vi.mock("@/prototype/mode", () => ({
  get PROTOTYPE_MODE() {
    return mode.proto;
  },
}));
const proto = vi.hoisted(() => ({
  startXenditTopup: vi.fn(),
  cancelXenditTopup: vi.fn(),
  fetchTopup: vi.fn(),
}));
vi.mock("@/prototype/backend", () => proto);
const linking = vi.hoisted(() => ({ openURL: vi.fn() }));
vi.mock("expo-linking", () => linking);

const { cancelXenditTopup, fetchTopup, openXenditCheckout, startXenditTopup } = await import("./rider-credit");

/** What supabase-js gives for a non-2xx Edge Function answer: the Response is on `context`. */
function httpError(status: number, body: unknown) {
  return {
    name: "FunctionsHttpError",
    message: "Edge Function returned a non-2xx status code",
    context: new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  };
}

describe("startXenditTopup (F6.3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("calls the xendit-topup function with the amount and returns the checkout", async () => {
    db.invoke.mockResolvedValue({
      data: { topupId: "t-1", checkoutUrl: "https://checkout.xendit.co/abc" },
      error: null,
    });
    expect(await startXenditTopup(50_000)).toEqual({ topupId: "t-1", checkoutUrl: "https://checkout.xendit.co/abc" });
    expect(db.invoke).toHaveBeenCalledWith("xendit-topup", { body: { amountCentavos: 50_000 } });
  });

  it("shows the function's own rider copy from the error body", async () => {
    db.invoke.mockResolvedValue({
      data: null,
      error: httpError(502, { error: "GCash isn't answering. Try again in a minute." }),
    });
    expect(await startXenditTopup(50_000)).toEqual({ error: "GCash isn't answering. Try again in a minute." });
  });

  it("maps a technical error body through friendlyError", async () => {
    db.invoke.mockResolvedValue({ data: null, error: httpError(400, { error: "top-up not found" }) });
    expect((await startXenditTopup(50_000)).error).toMatch(/couldn't find that top-up/i);
  });

  it("falls back to plain copy when the body can't be read", async () => {
    db.invoke.mockResolvedValue({
      data: null,
      error: { name: "FunctionsHttpError", message: "Edge Function returned a non-2xx status code", context: {} },
    });
    expect((await startXenditTopup(50_000)).error).toMatch(/GCash payment/);
  });

  it("refuses an answer without a checkout", async () => {
    db.invoke.mockResolvedValue({ data: { topupId: "t-1" }, error: null });
    expect((await startXenditTopup(50_000)).error).toMatch(/GCash payment/);
  });

  it("uses the prototype backend in PROTOTYPE_MODE and never calls the function", async () => {
    mode.proto = true;
    proto.startXenditTopup.mockResolvedValue({ topupId: "topup-1", checkoutUrl: "https://checkout.norte.test/topup-1" });
    expect(await startXenditTopup(30_000)).toEqual({
      topupId: "topup-1",
      checkoutUrl: "https://checkout.norte.test/topup-1",
    });
    expect(proto.startXenditTopup).toHaveBeenCalledWith(30_000);
    expect(db.invoke).not.toHaveBeenCalled();
  });
});

describe("cancelXenditTopup (F6.3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("calls rider_cancel_xendit_topup with the id", async () => {
    db.rpc.mockResolvedValue({ data: { id: "t-1", status: "cancelled" }, error: null });
    expect(await cancelXenditTopup("t-1")).toEqual({});
    expect(db.rpc).toHaveBeenCalledWith("rider_cancel_xendit_topup", { p_topup_id: "t-1" });
  });

  it("maps a refusal", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "top-up not found" } });
    expect((await cancelXenditTopup("t-1")).error).toMatch(/couldn't find that top-up/i);
  });
});

describe("fetchTopup (F6.3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  function selectReturning(result: { data: unknown; error: unknown }) {
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      maybeSingle: vi.fn(async () => result),
    };
    db.from.mockReturnValue(chain);
    return chain;
  }

  it("reads one row with its method, checkout and expiry", async () => {
    const chain = selectReturning({
      data: {
        id: "t-1",
        amount_centavos: 50_000,
        method: "xendit",
        gcash_reference: null,
        status: "approved",
        review_note: null,
        checkout_url: "https://checkout.xendit.co/abc",
        expires_at: "2026-12-23T10:00:00Z",
        created_at: "2026-12-23T09:00:00Z",
      },
      error: null,
    });
    expect(await fetchTopup("t-1")).toEqual({
      row: {
        id: "t-1",
        amountCentavos: 50_000,
        method: "xendit",
        gcashReference: null,
        status: "approved",
        reviewNote: null,
        checkoutUrl: "https://checkout.xendit.co/abc",
        expiresAt: "2026-12-23T10:00:00Z",
        createdAt: "2026-12-23T09:00:00Z",
      },
    });
    expect(db.from).toHaveBeenCalledWith("rider_credit_topups");
    expect(chain.eq).toHaveBeenCalledWith("id", "t-1");
  });

  it("says so when the row isn't there", async () => {
    selectReturning({ data: null, error: null });
    expect((await fetchTopup("t-x")).error).toMatch(/couldn't find that top-up/i);
  });

  it("uses the prototype backend in PROTOTYPE_MODE", async () => {
    mode.proto = true;
    proto.fetchTopup.mockResolvedValue({ row: { id: "topup-1", status: "approved" } });
    expect((await fetchTopup("topup-1")).row?.status).toBe("approved");
    expect(db.from).not.toHaveBeenCalled();
  });
});

describe("openXenditCheckout (F6.3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("opens the checkout URL", async () => {
    linking.openURL.mockResolvedValue(true);
    expect(await openXenditCheckout("https://checkout.xendit.co/abc")).toEqual({});
    expect(linking.openURL).toHaveBeenCalledWith("https://checkout.xendit.co/abc");
  });

  it("refuses anything but https", async () => {
    expect((await openXenditCheckout("http://evil.example/abc")).error).toBeTruthy();
    expect(linking.openURL).not.toHaveBeenCalled();
  });

  it("says so when the phone can't open it", async () => {
    linking.openURL.mockRejectedValue(new Error("no browser"));
    expect((await openXenditCheckout("https://checkout.xendit.co/abc")).error).toMatch(/couldn't open GCash/i);
  });

  it("opens nothing in PROTOTYPE_MODE (the fake checkout isn't a real page)", async () => {
    mode.proto = true;
    expect(await openXenditCheckout("https://checkout.norte.test/topup-1")).toEqual({});
    expect(linking.openURL).not.toHaveBeenCalled();
  });
});
