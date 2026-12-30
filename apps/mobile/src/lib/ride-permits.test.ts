import { beforeEach, describe, expect, it, vi } from "vitest";

// F4.1 Pasakay: the rider's "Passenger rides" screen. The checklist follows the shared rule (an approved permit is
// valid through its expiry day in Manila), and uploads go to ride-permit-upload as multipart, like kyc-upload.
const db = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  auth: { getSession: vi.fn() },
}));
vi.mock("./supabase", () => ({
  supabase: db,
  supabaseAnonKey: "anon-key",
  supabaseConfigured: true,
  supabaseUrl: "https://example.supabase.co",
}));
vi.mock("./kyc-upload", () => ({
  captureKycPhoto: vi.fn(async () => ({ uri: "file:///permit.jpg", mimeType: "image/jpeg" })),
  readFileAsArrayBuffer: vi.fn(async () => new Uint8Array(1024).buffer),
  resolveKycMime: () => "image/jpeg",
}));
const mode = vi.hoisted(() => ({ proto: false }));
vi.mock("@/prototype/mode", () => ({
  get PROTOTYPE_MODE() {
    return mode.proto;
  },
}));
const proto = vi.hoisted(() => ({
  uploadRidePermit: vi.fn(async () => ({})),
  applyRideType: vi.fn(),
  fetchMyRidePermits: vi.fn(),
}));
vi.mock("@/prototype/backend", () => proto);

const { ridePermitChecklist, rideTypeStatus, uploadRidePermit, fetchMyRidePermits, applyRideType, applicationChanges } = await import(
  "./ride-permits"
);
type RideProfile = import("./ride-permits").RideProfile;
type RidePermitRow = import("./ride-permits").RidePermitRow;

const TODAY = "2026-12-30";

const tricycle = (isUnitOwner = true): RideProfile => ({
  rideType: "tricycle",
  isUnitOwner,
  franchiseZoneId: "zone-1",
  passengerLimit: 3,
  appliedAt: "2026-12-29T00:00:00Z",
  updatedAt: "2026-12-29T00:00:00Z",
});

const permit = (kind: RidePermitRow["kind"], patch: Partial<RidePermitRow> = {}): RidePermitRow => ({
  id: `p-${kind}`,
  rideType: "tricycle",
  kind,
  status: "approved",
  expiresOn: "2027-06-30",
  reviewNote: null,
  uploadedAt: "2026-12-29T00:00:00Z",
  ...patch,
});

describe("ridePermitChecklist", () => {
  it("marks an approved permit that expired yesterday as expired", () => {
    const rows = ridePermitChecklist(tricycle(), [permit("mtop", { expiresOn: "2026-12-29" })], TODAY);
    expect(rows.find((r) => r.kind === "mtop")).toMatchObject({ state: "expired", expiresOn: "2026-12-29" });
  });

  it("keeps an approved permit that expires today approved", () => {
    const rows = ridePermitChecklist(tricycle(), [permit("mtop", { expiresOn: TODAY })], TODAY);
    expect(rows.find((r) => r.kind === "mtop")).toMatchObject({ state: "approved", expiresOn: TODAY });
  });

  it("asks for the operator authorisation only when the rider doesn't own the unit", () => {
    expect(ridePermitChecklist(tricycle(true), [], TODAY).map((r) => r.kind)).not.toContain("operator_authorization");
    const renter = ridePermitChecklist(tricycle(false), [], TODAY);
    expect(renter.find((r) => r.kind === "operator_authorization")).toMatchObject({
      state: "missing",
      label: "Operator authorisation",
      expiresOn: null,
    });
  });

  it("shows pending and rejected uploads, and ignores the other ride type's permits", () => {
    const rows = ridePermitChecklist(
      tricycle(),
      [
        permit("mtop", { status: "pending" }),
        permit("vehicle_or", { status: "rejected", reviewNote: "Blurry photo, retake it." }),
        permit("vehicle_cr", { rideType: "motorcycle" }),
      ],
      TODAY,
    );
    expect(rows.find((r) => r.kind === "mtop")?.state).toBe("pending");
    expect(rows.find((r) => r.kind === "vehicle_or")).toMatchObject({ state: "rejected", reviewNote: "Blurry photo, retake it." });
    expect(rows.find((r) => r.kind === "vehicle_cr")?.state).toBe("missing");
  });
});

describe("applicationChanges (the re-review warning)", () => {
  const motorcycle = (isUnitOwner: boolean): RideProfile => ({
    rideType: "motorcycle",
    isUnitOwner,
    franchiseZoneId: null,
    passengerLimit: 1,
    appliedAt: "2026-12-29T00:00:00Z",
    updatedAt: "2026-12-29T00:00:00Z",
  });

  it("doesn't warn for a motorcycle ownership-only change: it changes no motorcycle permit", () => {
    expect(
      applicationChanges(motorcycle(true), { rideType: "motorcycle", isUnitOwner: false, franchiseZoneId: null, passengerLimit: 1 }),
    ).toBe(false);
  });

  it("still warns for a tricycle ownership change, and for a town or passenger-limit change", () => {
    const base = { rideType: "tricycle" as const, isUnitOwner: true, franchiseZoneId: "zone-1", passengerLimit: 3 };
    expect(applicationChanges(tricycle(true), base)).toBe(false);
    expect(applicationChanges(tricycle(true), { ...base, isUnitOwner: false })).toBe(true);
    expect(applicationChanges(tricycle(true), { ...base, franchiseZoneId: "zone-2" })).toBe(true);
    expect(applicationChanges(tricycle(true), { ...base, passengerLimit: 4 })).toBe(true);
  });
});

describe("rideTypeStatus", () => {
  it("goes from not applied, to papers needed, to waiting for review, to approved with the first expiry", () => {
    expect(rideTypeStatus(null, [])).toEqual({ state: "not_applied", expiresOn: null });
    const profile = tricycle();
    expect(rideTypeStatus(profile, ridePermitChecklist(profile, [], TODAY)).state).toBe("papers_needed");

    const kinds = ridePermitChecklist(profile, [], TODAY).map((r) => r.kind);
    const pending = kinds.map((kind) => permit(kind, { status: "pending" }));
    expect(rideTypeStatus(profile, ridePermitChecklist(profile, pending, TODAY)).state).toBe("pending");

    const approved = kinds.map((kind, i) => permit(kind, { expiresOn: i === 2 ? "2027-01-15" : "2027-06-30" }));
    expect(rideTypeStatus(profile, ridePermitChecklist(profile, approved, TODAY))).toEqual({
      state: "approved",
      expiresOn: "2027-01-15",
    });
  });
});

describe("uploadRidePermit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
    db.auth.getSession.mockResolvedValue({ data: { session: { access_token: "token-1" } } });
  });

  it("posts ride_type, kind and expires_on with the photo to ride-permit-upload", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "p-1", status: "pending" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(
      await uploadRidePermit({ rideType: "tricycle", kind: "mtop", expiresOn: "2027-06-30", uri: "file:///permit.jpg" }),
    ).toEqual({});

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.supabase.co/functions/v1/ride-permit-upload");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token-1");
    expect((init.headers as Record<string, string>)["Content-Type"]).toMatch(/^multipart\/form-data; boundary=/);
    const body = new TextDecoder().decode(init.body as Uint8Array);
    expect(body).toMatch(/name="ride_type"\r\n\r\ntricycle\r\n/);
    expect(body).toMatch(/name="kind"\r\n\r\nmtop\r\n/);
    expect(body).toMatch(/name="expires_on"\r\n\r\n2027-06-30\r\n/);
    expect(body).toMatch(/name="file"; filename="mtop.jpg"/);
    vi.unstubAllGlobals();
  });

  it("sends no expires_on for a permit that doesn't expire, and shows the function's message on failure", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ error: "Apply for tricycle rides before uploading permits." }), { status: 403 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await uploadRidePermit({
      rideType: "tricycle",
      kind: "operator_authorization",
      expiresOn: null,
      uri: "file:///permit.jpg",
    });
    expect(result.error).toBe("Apply for tricycle rides before uploading permits.");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new TextDecoder().decode(init.body as Uint8Array)).not.toMatch(/expires_on/);
    vi.unstubAllGlobals();
  });

  it("never calls fetch in prototype mode", async () => {
    mode.proto = true;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const input = { rideType: "tricycle" as const, kind: "mtop" as const, expiresOn: "2027-06-30", uri: "prototype://photo.jpg" };
    expect(await uploadRidePermit(input)).toEqual({});
    expect(proto.uploadRidePermit).toHaveBeenCalledWith(input);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.auth.getSession).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("applyRideType and fetchMyRidePermits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("calls rider_apply_ride_type, with no franchise town and one passenger for a motorcycle", async () => {
    db.rpc.mockResolvedValue({
      data: {
        rider_id: "u-1",
        ride_type: "motorcycle",
        is_unit_owner: false,
        franchise_zone_id: null,
        passenger_limit: 1,
        applied_at: "2026-12-30T00:00:00Z",
        updated_at: "2026-12-30T00:00:00Z",
      },
      error: null,
    });
    const result = await applyRideType({ rideType: "motorcycle", isUnitOwner: false, franchiseZoneId: "zone-1", passengerLimit: 3 });
    expect(db.rpc).toHaveBeenCalledWith("rider_apply_ride_type", {
      p_ride_type: "motorcycle",
      p_is_unit_owner: false,
      p_franchise_zone_id: null,
      p_passenger_limit: 1,
    });
    expect(result.profile).toEqual({
      rideType: "motorcycle",
      isUnitOwner: false,
      franchiseZoneId: null,
      passengerLimit: 1,
      appliedAt: "2026-12-30T00:00:00Z",
      updatedAt: "2026-12-30T00:00:00Z",
    });
  });

  it("passes the RPC's own sentence to the rider", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "Choose the town that franchised your tricycle." } });
    const result = await applyRideType({ rideType: "tricycle", isUnitOwner: true, franchiseZoneId: null, passengerLimit: 3 });
    expect(result.error).toBe("Choose the town that franchised your tricycle.");
  });

  it("maps the rider's own profiles and permits to camelCase", async () => {
    const rows: Record<string, unknown[]> = {
      rider_ride_profiles: [
        {
          ride_type: "tricycle",
          is_unit_owner: true,
          franchise_zone_id: "zone-1",
          passenger_limit: 4,
          applied_at: "2026-12-29T00:00:00Z",
          updated_at: "2026-12-29T00:00:00Z",
        },
      ],
      rider_ride_permits: [
        {
          id: "p-1",
          ride_type: "tricycle",
          kind: "mtop",
          status: "pending",
          expires_on: "2027-06-30",
          review_note: null,
          uploaded_at: "2026-12-29T01:00:00Z",
        },
      ],
    };
    db.from.mockImplementation((table: string) => ({ select: async () => ({ data: rows[table], error: null }) }));

    expect(await fetchMyRidePermits()).toEqual({
      profiles: [
        {
          rideType: "tricycle",
          isUnitOwner: true,
          franchiseZoneId: "zone-1",
          passengerLimit: 4,
          appliedAt: "2026-12-29T00:00:00Z",
          updatedAt: "2026-12-29T00:00:00Z",
        },
      ],
      permits: [
        {
          id: "p-1",
          rideType: "tricycle",
          kind: "mtop",
          status: "pending",
          expiresOn: "2027-06-30",
          reviewNote: null,
          uploadedAt: "2026-12-29T01:00:00Z",
        },
      ],
    });
  });
});
