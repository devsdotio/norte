import { beforeEach, describe, expect, it, vi } from "vitest";

// F6.3 Pay with GCash: the app starts a PayMongo payment through the paymongo-topup Edge Function and only reads the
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
  startOnlineTopup: vi.fn(),
  cancelOnlineTopup: vi.fn(),
  fetchTopup: vi.fn(),
}));
vi.mock("@/prototype/backend", () => proto);
const linking = vi.hoisted(() => ({ openURL: vi.fn() }));
vi.mock("expo-linking", () => linking);

const { cancelOnlineTopup, fetchCreditSummary, fetchOwnTopups, fetchTopup, openOnlineCheckout, startOnlineTopup } =
  await import("./rider-credit");

/** What supabase-js gives for a non-2xx Edge Function answer: the Response is on `context`. */
function httpError(status: number, body: unknown) {
  return {
    name: "FunctionsHttpError",
    message: "Edge Function returned a non-2xx status code",
    context: new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  };
}

describe("startOnlineTopup (F6.3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("calls the paymongo-topup function with the amount and returns the checkout", async () => {
    db.invoke.mockResolvedValue({
      data: { topupId: "t-1", checkoutUrl: "https://checkout.paymongo.com/abc" },
      error: null,
    });
    expect(await startOnlineTopup(50_000)).toEqual({ topupId: "t-1", checkoutUrl: "https://checkout.paymongo.com/abc" });
    expect(db.invoke).toHaveBeenCalledWith("paymongo-topup", { body: { amountCentavos: 50_000 } });
  });

  it("shows the function's own rider copy from the error body", async () => {
    db.invoke.mockResolvedValue({
      data: null,
      error: httpError(502, { error: "Online payment isn't answering. Try again in a minute." }),
    });
    expect(await startOnlineTopup(50_000)).toEqual({ error: "Online payment isn't answering. Try again in a minute." });
  });

  it("maps a technical error body through friendlyError", async () => {
    db.invoke.mockResolvedValue({ data: null, error: httpError(400, { error: "top-up not found" }) });
    expect((await startOnlineTopup(50_000)).error).toMatch(/couldn't find that top-up/i);
  });

  it("falls back to plain copy when the body can't be read", async () => {
    db.invoke.mockResolvedValue({
      data: null,
      error: { name: "FunctionsHttpError", message: "Edge Function returned a non-2xx status code", context: {} },
    });
    expect((await startOnlineTopup(50_000)).error).toMatch(/GCash payment/);
  });

  it("refuses an answer without a checkout", async () => {
    db.invoke.mockResolvedValue({ data: { topupId: "t-1" }, error: null });
    expect((await startOnlineTopup(50_000)).error).toMatch(/GCash payment/);
  });

  it("uses the prototype backend in PROTOTYPE_MODE and never calls the function", async () => {
    mode.proto = true;
    proto.startOnlineTopup.mockResolvedValue({ topupId: "topup-1", checkoutUrl: "https://checkout.norte.test/topup-1" });
    expect(await startOnlineTopup(30_000)).toEqual({
      topupId: "topup-1",
      checkoutUrl: "https://checkout.norte.test/topup-1",
    });
    expect(proto.startOnlineTopup).toHaveBeenCalledWith(30_000);
    expect(db.invoke).not.toHaveBeenCalled();
  });
});

describe("cancelOnlineTopup (F6.3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("calls rider_cancel_online_topup with the id", async () => {
    db.rpc.mockResolvedValue({ data: { id: "t-1", status: "cancelled" }, error: null });
    expect(await cancelOnlineTopup("t-1")).toEqual({});
    expect(db.rpc).toHaveBeenCalledWith("rider_cancel_online_topup", { p_topup_id: "t-1" });
  });

  it("maps a refusal", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "top-up not found" } });
    expect((await cancelOnlineTopup("t-1")).error).toMatch(/couldn't find that top-up/i);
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
        method: "paymongo",
        gcash_reference: null,
        status: "approved",
        review_note: null,
        checkout_url: "https://checkout.paymongo.com/abc",
        expires_at: "2026-12-23T10:00:00Z",
        created_at: "2026-12-23T09:00:00Z",
      },
      error: null,
    });
    expect(await fetchTopup("t-1")).toEqual({
      row: {
        id: "t-1",
        amountCentavos: 50_000,
        method: "paymongo",
        gcashReference: null,
        status: "approved",
        reviewNote: null,
        checkoutUrl: "https://checkout.paymongo.com/abc",
        expiresAt: "2026-12-23T10:00:00Z",
        createdAt: "2026-12-23T09:00:00Z",
      },
    });
    expect(db.from).toHaveBeenCalledWith("rider_credit_topups");
    expect(chain.eq).toHaveBeenCalledWith("id", "t-1");
  });

  it("falls back to the pre-F6.3 columns when the new ones are missing (app shipped before db push)", async () => {
    const legacy = {
      id: "t-2",
      amount_centavos: 30_000,
      gcash_reference: "1234567890123",
      status: "pending",
      review_note: null,
      created_at: "2026-12-23T09:00:00Z",
    };
    const results = [
      { data: null, error: { code: "42703", message: "column rider_credit_topups.method does not exist" } },
      { data: legacy, error: null },
    ];
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      maybeSingle: vi.fn(async () => results.shift()),
    };
    db.from.mockReturnValue(chain);
    expect(await fetchTopup("t-2")).toEqual({
      row: {
        id: "t-2",
        amountCentavos: 30_000,
        method: "gcash_manual",
        gcashReference: "1234567890123",
        status: "pending",
        reviewNote: null,
        checkoutUrl: null,
        expiresAt: null,
        createdAt: "2026-12-23T09:00:00Z",
      },
    });
    expect(chain.select).toHaveBeenNthCalledWith(2, "id, amount_centavos, gcash_reference, status, review_note, created_at");
  });

  it("does not retry on other errors", async () => {
    const chain = selectReturning({ data: null, error: { code: "42501", message: "permission denied" } });
    expect((await fetchTopup("t-1")).error).toBeTruthy();
    expect(chain.select).toHaveBeenCalledTimes(1);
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

describe("fetchOwnTopups before the F6.3 migrations (deploy order)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("retries with the old columns and reads every row as a manual top-up", async () => {
    const results = [
      { data: null, error: { message: "column rider_credit_topups.method does not exist" } },
      {
        data: [
          {
            id: "t-3",
            amount_centavos: "20000",
            gcash_reference: "9876543210123",
            status: "approved",
            review_note: "ok",
            created_at: "2026-12-22T09:00:00Z",
          },
        ],
        error: null,
      },
    ];
    const chain = {
      select: vi.fn(() => chain),
      order: vi.fn(() => chain),
      limit: vi.fn(async () => results.shift()),
    };
    db.from.mockReturnValue(chain);
    const rows = await fetchOwnTopups();
    expect(rows).toEqual([
      {
        id: "t-3",
        amountCentavos: 20_000,
        method: "gcash_manual",
        gcashReference: "9876543210123",
        status: "approved",
        reviewNote: "ok",
        checkoutUrl: null,
        expiresAt: null,
        createdAt: "2026-12-22T09:00:00Z",
      },
    ]);
    expect(chain.select).toHaveBeenCalledTimes(2);
  });
});

describe("fetchCreditSummary switches (deploy order)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("keeps the manual form open and Pay with GCash shut when the old summary has no switches", async () => {
    db.rpc.mockResolvedValue({
      data: [{ available_centavos: 100, held_centavos: 0, min_online_centavos: 50, pending_topup_centavos: 0 }],
      error: null,
    });
    const summary = await fetchCreditSummary();
    expect(summary.manualEnabled).toBe(true);
    expect(summary.onlineEnabled).toBe(false);
  });

  it("follows the switches when the summary has them", async () => {
    db.rpc.mockResolvedValue({
      data: [
        {
          available_centavos: 100,
          held_centavos: 0,
          min_online_centavos: 50,
          pending_topup_centavos: 0,
          manual_enabled: false,
          online_enabled: true,
        },
      ],
      error: null,
    });
    const summary = await fetchCreditSummary();
    expect(summary.manualEnabled).toBe(false);
    expect(summary.onlineEnabled).toBe(true);
  });
});

describe("openOnlineCheckout (F6.3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("opens the checkout URL", async () => {
    linking.openURL.mockResolvedValue(true);
    expect(await openOnlineCheckout("https://checkout.paymongo.com/abc")).toEqual({});
    expect(linking.openURL).toHaveBeenCalledWith("https://checkout.paymongo.com/abc");
  });

  it("refuses anything but https", async () => {
    expect((await openOnlineCheckout("http://evil.example/abc")).error).toBeTruthy();
    expect(linking.openURL).not.toHaveBeenCalled();
  });

  it("says so when the phone can't open it", async () => {
    linking.openURL.mockRejectedValue(new Error("no browser"));
    expect((await openOnlineCheckout("https://checkout.paymongo.com/abc")).error).toMatch(/couldn't open GCash/i);
  });

  it("opens nothing in PROTOTYPE_MODE (the fake checkout isn't a real page)", async () => {
    mode.proto = true;
    expect(await openOnlineCheckout("https://checkout.norte.test/topup-1")).toEqual({});
    expect(linking.openURL).not.toHaveBeenCalled();
  });
});
