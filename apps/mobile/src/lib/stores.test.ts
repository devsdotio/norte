import { beforeEach, describe, expect, it, vi } from "vitest";

// F2.7 store directory: the app reads listed stores (and the customer's own pending ones) through RLS, adds a store
// with customer_add_store and links it to a new Pabili with customer_set_errand_store. The RPCs' own sentences
// reach the customer unchanged; a row the app can't read is left out rather than shown broken.
const db = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("./supabase", () => ({ supabase: db }));
const mode = vi.hoisted(() => ({ proto: false }));
vi.mock("@/prototype/mode", () => ({
  get PROTOTYPE_MODE() {
    return mode.proto;
  },
}));
vi.mock("@/prototype/backend", () => ({}));

const { addStore, fetchPopularStoreIds, fetchRecentStoreIds, fetchStores, mapStore, setErrandStore } = await import("./stores");

// EWKB hex for POINT(124 11.05) with SRID 4326, as PostgREST returns a geography column.
const POINT = "0101000020E61000000000000000005F409A99999999192640";
const ROW = { id: "s-1", name: "Bogo Fresh Mart", category: "grocery", location: POINT, note: "Plaza", hours: null, status: "listed" };

function selectReturning(result: { data: unknown; error: unknown }) {
  const chain = {
    select: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(async () => result),
  };
  db.from.mockReturnValue(chain);
  return chain;
}

beforeEach(() => {
  db.rpc.mockReset();
  db.from.mockReset();
  mode.proto = false;
});

describe("mapStore", () => {
  it("maps a row to the app's shape", () => {
    const store = mapStore(ROW);
    expect(store).toMatchObject({ id: "s-1", name: "Bogo Fresh Mart", category: "grocery", note: "Plaza", status: "listed" });
    expect(store?.location.lng).toBeCloseTo(124, 6);
    expect(store?.location.lat).toBeCloseTo(11.05, 6);
  });

  it("leaves out a row without a readable pin or a known category", () => {
    expect(mapStore({ ...ROW, location: null })).toBeNull();
    expect(mapStore({ ...ROW, category: "bakery" })).toBeNull();
  });

  it("reads pending as pending and anything unknown as listed", () => {
    expect(mapStore({ ...ROW, status: "pending" })?.status).toBe("pending");
    expect(mapStore({ ...ROW, status: "weird" })?.status).toBe("listed");
  });
});

describe("fetchStores", () => {
  it("selects only the columns apps may read (not who added or reviewed a store)", async () => {
    const chain = selectReturning({ data: [ROW, { ...ROW, id: "s-2", location: null }], error: null });
    const result = await fetchStores();
    expect(db.from).toHaveBeenCalledWith("stores");
    const columns = (chain.select.mock.calls[0] as unknown as [string])[0];
    expect(columns).not.toMatch(/created_by|reviewed_by|\*/);
    expect(result.stores?.map((s) => s.id)).toEqual(["s-1"]);
  });

  it("explains a failed load", async () => {
    selectReturning({ data: null, error: { message: "Failed to fetch" } });
    const result = await fetchStores();
    expect(result.stores).toBeUndefined();
    expect(result.error).toBeTruthy();
  });
});

describe("recent stores", () => {
  it("are unknown when they can't be read (the search still works; a saved copy may stand in)", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await fetchRecentStoreIds()).toBeNull();
  });

  it("keep the server's order", async () => {
    db.rpc.mockResolvedValue({ data: [{ ...ROW, id: "b" }, { ...ROW, id: "a" }], error: null });
    expect(await fetchRecentStoreIds()).toEqual(["b", "a"]);
    expect(db.rpc).toHaveBeenCalledWith("customer_recent_stores");
  });
});

describe("popular stores", () => {
  it("ask for this zone and come back in rank order, ids only", async () => {
    db.rpc.mockResolvedValue({
      data: [
        { store_id: "b", rank: 2 },
        { store_id: "a", rank: 1 },
        { store_id: null, rank: 3 },
      ],
      error: null,
    });
    expect(await fetchPopularStoreIds()).toEqual(["a", "b"]);
    expect(db.rpc).toHaveBeenCalledWith("popular_stores", { p_zone_slug: "bogo-city" });
  });

  it("are unknown when they can't be read (Home shows stores by name)", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await fetchPopularStoreIds()).toBeNull();
  });
});

describe("addStore", () => {
  it("sends the name, kind, pin and landmark", async () => {
    db.rpc.mockResolvedValue({ data: { ...ROW, status: "pending" }, error: null });
    const result = await addStore({ name: "Bogo Fresh Mart", category: "grocery", pin: { lng: 124, lat: 11.05 }, note: "Plaza" });
    expect(db.rpc).toHaveBeenCalledWith("customer_add_store", {
      p_name: "Bogo Fresh Mart",
      p_category: "grocery",
      p_lng: 124,
      p_lat: 11.05,
      p_note: "Plaza",
    });
    expect(result.store?.status).toBe("pending");
  });

  it("passes the server's sentences through", async () => {
    for (const message of [
      "You've added the most stores for today. Pick one from the list, or try again tomorrow.",
      "That spot is outside the area Norte serves.",
      "Your account is on hold. Contact Norte support.",
    ]) {
      db.rpc.mockResolvedValue({ data: null, error: { message } });
      expect((await addStore({ name: "X Store", category: "other", pin: { lng: 124, lat: 11.05 }, note: null })).error).toBe(
        message,
      );
    }
  });
});

describe("setErrandStore", () => {
  it("links the store to the errand", async () => {
    db.rpc.mockResolvedValue({ data: {}, error: null });
    expect(await setErrandStore("e-1", "s-1")).toEqual({});
    expect(db.rpc).toHaveBeenCalledWith("customer_set_errand_store", { p_errand_id: "e-1", p_store_id: "s-1" });
  });

  it("passes the server's refusals through", async () => {
    for (const message of [
      "The store pin doesn't match the store. Pick the store again.",
      "The store can't be changed once a rider has the errand.",
      "That store isn't available. Pick another.",
    ]) {
      db.rpc.mockResolvedValue({ data: null, error: { message } });
      expect((await setErrandStore("e-1", "s-1")).error).toBe(message);
    }
  });

  it("does nothing in the prototype", async () => {
    mode.proto = true;
    expect(await setErrandStore("e-1", "s-1")).toEqual({});
    expect(db.rpc).not.toHaveBeenCalled();
  });
});
