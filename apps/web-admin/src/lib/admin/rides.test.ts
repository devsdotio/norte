import { PricingModel, RideType, type RideFareConfig } from "@norte/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * F4.1 / F4.5 — the admin's passenger-ride writes and reads. The service client is a fake that logs every call,
 * so each test can check that `assertAdmin` ran first and what reached the RPC.
 */

const calls: string[] = [];
const rpc = vi.fn();
let tableRows: Record<string, unknown[]> = {};
let signError: { message: string } | null = null;

/** A query builder: every filter returns itself; awaiting it (or maybeSingle) gives the table's rows. */
function query(table: string) {
  const result = () => ({ data: tableRows[table] ?? [], error: null });
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "in", "order", "limit"]) {
    builder[method] = () => builder;
  }
  builder.maybeSingle = async () => ({ data: (tableRows[table] ?? [])[0] ?? null, error: null });
  builder.then = (resolve: (value: unknown) => unknown) => resolve(result());
  return builder;
}

const client = {
  rpc: (name: string, args: unknown) => {
    calls.push(`rpc:${name}`);
    return rpc(name, args);
  },
  from: (table: string) => {
    calls.push(`from:${table}`);
    return query(table);
  },
  storage: {
    from: () => ({
      createSignedUrls: async (paths: string[], seconds: number) => {
        calls.push(`sign:${seconds}`);
        if (signError) return { data: null, error: signError };
        return { data: paths.map((path) => ({ path, signedUrl: `https://signed.test/${path}` })), error: null };
      },
    }),
  },
};

vi.mock("@/lib/admin/session", () => ({
  assertAdmin: vi.fn(async () => {
    calls.push("assertAdmin");
    return { userId: "admin-1", email: null, displayName: "Admin" };
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => client,
}));

const {
  fetchRidePermitQueue,
  fetchZoneRides,
  reviewRidePermit,
  setRideDiscount,
  setZoneRideFare,
  setZoneRideSettings,
} = await import("./rides");

const TRICYCLE_FARE: RideFareConfig = {
  pricingModel: PricingModel.PerKm,
  baseFeeCentavos: 1_500,
  includedMeters: 1_000,
  perKmCentavos: 500,
  bands: [],
  roundingStepCentavos: 100,
  maxDistanceMeters: 20_000,
  perPassenger: true,
  specialTripFeeCentavos: null,
  sourceReference: "Bogo City Ord. No. 12, s. 2025",
};

beforeEach(() => {
  calls.length = 0;
  rpc.mockReset();
  rpc.mockResolvedValue({ data: null, error: null });
  tableRows = {};
  signError = null;
});

/** assertAdmin was called, and before the first database call. */
function expectAdminFirst() {
  expect(calls[0]).toBe("assertAdmin");
  expect(calls.length).toBeGreaterThan(1);
}

describe("every function checks the admin before touching the database", () => {
  it("fetchZoneRides", async () => {
    await fetchZoneRides("zone-1");
    expectAdminFirst();
  });

  it("setZoneRideSettings", async () => {
    await setZoneRideSettings({
      zoneId: "zone-1",
      type: RideType.Tricycle,
      enabled: false,
      platformAuthorized: false,
      commissionPermille: 120,
      confirmZoneName: "Bogo City",
    });
    expectAdminFirst();
    expect(calls).toContain("rpc:admin_set_zone_ride_settings");
    expect(rpc).toHaveBeenCalledWith("admin_set_zone_ride_settings", {
      p_admin_id: "admin-1",
      p_zone_id: "zone-1",
      p_ride_type: "tricycle",
      p_enabled: false,
      p_platform_authorized: false,
      p_commission_permille: 120,
      p_confirm_zone_name: "Bogo City",
    });
  });

  it("setZoneRideFare", async () => {
    await setZoneRideFare({
      zoneId: "zone-1",
      type: RideType.Tricycle,
      config: TRICYCLE_FARE,
      note: "First fare from the city ordinance.",
      expectedVersionId: null,
      confirmZoneName: "Bogo City",
    });
    expectAdminFirst();
    expect(calls).toContain("rpc:admin_set_zone_ride_fare");
  });

  it("setRideDiscount", async () => {
    await setRideDiscount(200);
    expectAdminFirst();
    expect(rpc).toHaveBeenCalledWith("admin_set_ride_discount", { p_admin_id: "admin-1", p_permille: 200 });
  });

  it("fetchRidePermitQueue", async () => {
    await fetchRidePermitQueue({ status: "pending" });
    expectAdminFirst();
  });

  it("reviewRidePermit", async () => {
    await reviewRidePermit({
      permitId: "permit-1",
      approve: true,
      expiresOn: "2027-06-30",
      note: "",
      expectedUploadedAt: "2026-12-29T01:00:00.123456+00:00",
    });
    expectAdminFirst();
    expect(rpc).toHaveBeenCalledWith("admin_review_ride_permit", {
      p_admin_id: "admin-1",
      p_permit_id: "permit-1",
      p_approve: true,
      p_expires_on: "2027-06-30",
      p_note: null,
      p_expected_uploaded_at: "2026-12-29T01:00:00.123456+00:00",
    });
  });
});

describe("setZoneRideFare", () => {
  it("sends the version the admin reviewed, so a newer save is refused", async () => {
    await setZoneRideFare({
      zoneId: "zone-1",
      type: RideType.Tricycle,
      config: TRICYCLE_FARE,
      note: "New ordinance from January.",
      expectedVersionId: "version-7",
      confirmZoneName: "Bogo City",
    });
    const [name, args] = rpc.mock.calls[0]!;
    expect(name).toBe("admin_set_zone_ride_fare");
    expect(args).toMatchObject({
      p_admin_id: "admin-1",
      p_zone_id: "zone-1",
      p_ride_type: "tricycle",
      p_expected_version_id: "version-7",
      p_confirm_zone_name: "Bogo City",
      p_note: "New ordinance from January.",
      p_config: {
        pricing_model: "per_km",
        base_fee_centavos: 1_500,
        per_passenger: true,
        special_trip_fee_centavos: null,
        source_reference: "Bogo City Ord. No. 12, s. 2025",
      },
    });
  });

  it("sends a null version for the first fare", async () => {
    await setZoneRideFare({
      zoneId: "zone-1",
      type: RideType.Tricycle,
      config: TRICYCLE_FARE,
      note: "First fare from the city ordinance.",
      expectedVersionId: null,
      confirmZoneName: "Bogo City",
    });
    expect(rpc.mock.calls[0]![1]).toHaveProperty("p_expected_version_id", null);
  });

  it("refuses a fare the shared rules reject, without calling the RPC", async () => {
    await expect(
      setZoneRideFare({
        zoneId: "zone-1",
        type: RideType.Motorcycle,
        config: TRICYCLE_FARE, // per passenger: wrong for a motorcycle
        note: "Copied the tricycle fare by mistake.",
        expectedVersionId: null,
        confirmZoneName: "Bogo City",
      }),
    ).rejects.toThrow(/per ride/);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("reviewRidePermit", () => {
  it("throws on a reject with an empty note, without calling the RPC", async () => {
    await expect(
      reviewRidePermit({ permitId: "permit-1", approve: false, expiresOn: null, note: "   ", expectedUploadedAt: "2026-12-29T01:00:00Z" }),
    ).rejects.toThrow(/reason/i);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("sends the upload the admin opened, so a re-upload or changed application is refused", async () => {
    await reviewRidePermit({
      permitId: "permit-1",
      approve: false,
      expiresOn: null,
      note: "The photo is blurry.",
      expectedUploadedAt: "2026-12-29T01:00:00.654321+00:00",
    });
    expect(rpc.mock.calls[0]![1]).toHaveProperty("p_expected_uploaded_at", "2026-12-29T01:00:00.654321+00:00");
  });

  it("refuses a review that names no upload, without calling the RPC", async () => {
    await expect(
      reviewRidePermit({ permitId: "permit-1", approve: true, expiresOn: null, note: "", expectedUploadedAt: "" }),
    ).rejects.toThrow(/changed since you opened it/);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("setRideDiscount", () => {
  it("throws on more than 100% (1001 permille), without calling the RPC", async () => {
    await expect(setRideDiscount(1001)).rejects.toThrow(/0% to 100%/);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("fetchRidePermitQueue", () => {
  it("signs each image for 15 minutes and groups permits by rider", async () => {
    tableRows = {
      rider_ride_permits: [
        {
          id: "p1",
          rider_id: "r1",
          ride_type: "tricycle",
          kind: "mtop",
          storage_path: "r1/ride/tricycle/mtop/a.jpg",
          mime_type: "image/jpeg",
          expires_on: "2027-03-31",
          status: "pending",
          review_note: null,
          uploaded_at: "2026-12-29T01:00:00Z",
          rider: { display_name: "Ana", phone: "+639171234567" },
        },
        {
          id: "p2",
          rider_id: "r1",
          ride_type: "tricycle",
          kind: "passenger_helmet",
          storage_path: "r1/ride/tricycle/passenger_helmet/b.jpg",
          mime_type: "image/jpeg",
          expires_on: null,
          status: "pending",
          review_note: null,
          uploaded_at: "2026-12-29T02:00:00Z",
          rider: { display_name: "Ana", phone: "+639171234567" },
        },
      ],
    };
    const queue = await fetchRidePermitQueue({ status: "pending" });
    expect(calls).toContain(`sign:${15 * 60}`);
    expect(queue).toHaveLength(1);
    expect(queue[0]!.riderName).toBe("Ana");
    expect(queue[0]!.permits.map((p) => [p.id, p.imageUrl, p.needsExpiry])).toEqual([
      ["p1", "https://signed.test/r1/ride/tricycle/mtop/a.jpg", true],
      ["p2", "https://signed.test/r1/ride/tricycle/passenger_helmet/b.jpg", false],
    ]);
  });

  it("returns each permit's uploaded_at exactly as stored, for the review to send back", async () => {
    tableRows = {
      rider_ride_permits: [
        {
          id: "p1",
          rider_id: "r1",
          ride_type: "tricycle",
          kind: "mtop",
          storage_path: "r1/ride/tricycle/mtop/a.jpg",
          mime_type: "image/jpeg",
          expires_on: "2027-03-31",
          status: "pending",
          review_note: null,
          uploaded_at: "2026-12-29T01:00:00.123456+00:00",
          rider: { display_name: "Ana", phone: null },
        },
      ],
    };
    const queue = await fetchRidePermitQueue({ status: "pending" });
    expect(queue[0]!.permits[0]!.uploadedAt).toBe("2026-12-29T01:00:00.123456+00:00");
  });

  it("throws when the images can't be signed, rather than showing permits with no image", async () => {
    tableRows = {
      rider_ride_permits: [
        {
          id: "p1",
          rider_id: "r1",
          ride_type: "tricycle",
          kind: "mtop",
          storage_path: "r1/ride/tricycle/mtop/a.jpg",
          mime_type: "image/jpeg",
          expires_on: "2027-03-31",
          status: "pending",
          review_note: null,
          uploaded_at: "2026-12-29T01:00:00Z",
          rider: { display_name: "Ana", phone: null },
        },
      ],
    };
    signError = { message: "Storage is unavailable" };
    await expect(fetchRidePermitQueue({ status: "pending" })).rejects.toThrow(/Storage is unavailable/);
  });
});
