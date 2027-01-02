import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const lookup = vi.fn();
vi.mock("./supabase", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    from: () => ({ select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: () => lookup(id) }) }) }),
  },
}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));
vi.mock("@/prototype/backend", () => ({}));

const row = (id: string) => ({
  id, kind: "padeliver", status: "awaiting_rider", settlement_mode: "customer_paid_seller",
  estimated_goods_centavos: 0, delivery_fee_centavos: 5000, description: "1 small box",
});
const lost = { data: null, error: { message: "TypeError: Network request timed out" } };
const order = (quoteId: string, description = "1 small box") => ({ quoteId, description, dropoffLandmark: "Blue gate" });

let place: typeof import("./errands").createPadeliverErrand;
beforeEach(async () => {
  vi.resetModules();
  rpc.mockReset();
  lookup.mockReset();
  place = (await import("./errands")).createPadeliverErrand;
});

describe("placing an order when the reply is lost", () => {
  it("finds the order that was placed instead of reporting an error", async () => {
    rpc.mockResolvedValueOnce(lost);
    lookup.mockResolvedValueOnce({ data: row("e1"), error: null });
    expect((await place(order("q1"))).errand?.id).toBe("e1");
    expect(lookup).toHaveBeenCalledWith("q1");
  });

  it("still offline: the next try finds the first order and places no second one", async () => {
    rpc.mockResolvedValueOnce(lost);
    lookup.mockResolvedValueOnce(lost);
    expect((await place(order("q1"))).error).toBeTruthy();
    lookup.mockResolvedValueOnce({ data: row("e1"), error: null });
    expect((await place(order("q2"))).errand?.id).toBe("e1");
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("nothing was placed: the next try places it", async () => {
    rpc.mockResolvedValueOnce(lost);
    lookup.mockResolvedValueOnce(lost);
    await place(order("q1"));
    lookup.mockResolvedValueOnce({ data: null, error: null });
    rpc.mockResolvedValueOnce({ data: row("e2"), error: null });
    expect((await place(order("q2"))).errand?.id).toBe("e2");
  });

  it("a different order is placed, not swapped for the earlier one", async () => {
    rpc.mockResolvedValueOnce(lost);
    lookup.mockResolvedValueOnce(lost);
    await place(order("q1"));
    lookup.mockResolvedValueOnce({ data: row("e1"), error: null });
    rpc.mockResolvedValueOnce({ data: row("e2"), error: null });
    expect((await place(order("q2", "2 kg rice"))).errand?.id).toBe("e2");
  });

  it("a refusal from the server is an error, with no lookup", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "That fee quote was already used. Check the fee again." } });
    expect((await place(order("q1"))).error).toContain("already used");
    expect(lookup).not.toHaveBeenCalled();
  });
});
