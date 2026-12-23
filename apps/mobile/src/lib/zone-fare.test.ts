import { beforeEach, describe, expect, it, vi } from "vitest";

const maybeSingle = vi.fn();
const query = { select: () => query, eq: () => query, maybeSingle };

vi.mock("./supabase", () => ({ supabase: { from: () => query } }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

const { deliveryFromLabel, fetchDeliveryFromCentavos } = await import("./zone-fare");

describe("deliveryFromLabel (F7.5)", () => {
  it("shows the zone fare in pesos", () => {
    expect(deliveryFromLabel(500)).toBe("Delivery from ₱5");
    expect(deliveryFromLabel(5550)).toBe("Delivery from ₱55.50");
  });

  it("is hidden when the fare is unknown", () => {
    expect(deliveryFromLabel(null)).toBeNull();
  });
});

describe("fetchDeliveryFromCentavos (F7.5)", () => {
  beforeEach(() => {
    maybeSingle.mockReset();
  });

  it("reads the zone's fare", async () => {
    maybeSingle.mockResolvedValue({ data: { delivery_fee_base_centavos: 500 }, error: null });
    await expect(fetchDeliveryFromCentavos()).resolves.toBe(500);
  });

  it("returns null when the query errors, never a default fare", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: "offline" } });
    await expect(fetchDeliveryFromCentavos()).resolves.toBeNull();
  });

  it("returns null when the zone is missing", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(fetchDeliveryFromCentavos()).resolves.toBeNull();
  });

  it("returns null when the request throws", async () => {
    maybeSingle.mockRejectedValue(new Error("network"));
    await expect(fetchDeliveryFromCentavos()).resolves.toBeNull();
  });
});
