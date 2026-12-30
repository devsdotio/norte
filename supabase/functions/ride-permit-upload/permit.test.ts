// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { RidePermitKind, RideType } from "../../../packages/shared/src/domain/rides.ts";
import type { DecodedImage } from "../_shared/kyc-image.ts";
import {
  handleRidePermitUpload,
  parsePermitForm,
  PERMIT_KINDS,
  permitStoragePath,
  RIDE_TYPES,
} from "./permit.ts";

const RIDER = "11111111-2222-3333-4444-555555555555";
const OTHER = "99999999-9999-9999-9999-999999999999";
const PERMIT_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const UUID = "0f0f0f0f-1111-2222-3333-444444444444";
const NEW_PATH = `${RIDER}/ride/tricycle/mtop/${UUID}.jpg`;
const OLD_PATH = `${RIDER}/ride/tricycle/mtop/old.jpg`;

function form(fields: Record<string, string | Blob | undefined> = {}): FormData {
  const all: Record<string, string | Blob | undefined> = {
    ride_type: "tricycle",
    kind: "mtop",
    expires_on: "2027-06-30",
    ...fields,
  };
  const data = new FormData();
  for (const [name, value] of Object.entries(all)) {
    if (value !== undefined) data.set(name, value);
  }
  return data;
}

function photo(): File {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, 800);
  view.setUint32(20, 600);
  return new File([bytes], "permit.png");
}

describe("parsePermitForm", () => {
  it("reads a good form", () => {
    assert.deepEqual(parsePermitForm(form()), {
      ok: true,
      rideType: "tricycle",
      kind: "mtop",
      expiresOn: "2027-06-30",
    });
  });

  it("allows no expiry date", () => {
    for (const expires_on of [undefined, ""]) {
      const parsed = parsePermitForm(form({ kind: "passenger_helmet", expires_on }));
      assert.ok(parsed.ok);
      assert.equal(parsed.expiresOn, null);
    }
  });

  it("rejects an unknown ride_type", () => {
    assert.equal(parsePermitForm(form({ ride_type: "jeepney" })).ok, false);
    assert.equal(parsePermitForm(form({ ride_type: undefined })).ok, false);
  });

  it("rejects an unknown kind", () => {
    assert.equal(parsePermitForm(form({ kind: "selfie" })).ok, false);
    assert.equal(parsePermitForm(form({ kind: "../mtop" })).ok, false);
  });

  it("rejects a malformed or impossible expires_on", () => {
    for (const expires_on of ["30-06-2027", "2027-6-30", "2027-02-30", "2027-13-01", "soon", "2027-06-30T00:00:00Z"]) {
      assert.equal(parsePermitForm(form({ expires_on })).ok, false, expires_on);
    }
  });

  it("knows the same ride types and permit kinds as @norte/shared", () => {
    assert.deepEqual([...RIDE_TYPES].sort(), Object.values(RideType).sort());
    assert.deepEqual([...PERMIT_KINDS].sort(), Object.values(RidePermitKind).sort());
  });
});

describe("permitStoragePath", () => {
  it("puts the image in the rider's ride permit folder", () => {
    assert.equal(permitStoragePath(RIDER, "tricycle", "mtop", UUID), NEW_PATH);
  });
});

type Failure = { code?: string; message: string };

type Scenario = {
  user?: string | null;
  profile?: boolean;
  previous?: string | null;
  readError?: boolean;
  uploadError?: boolean;
  recordError?: Failure;
  removeError?: boolean;
};

function setup(scenario: Scenario = {}) {
  const calls = {
    uploaded: [] as string[],
    removed: [] as string[],
    rpc: [] as [string, Record<string, unknown>][],
    filters: [] as [string, string, string][],
    logs: [] as string[],
    events: [] as string[],
    authorization: "",
  };
  const user = scenario.user === undefined ? RIDER : scenario.user;

  const client = {
    auth: {
      getUser: async () => ({ data: { user: user ? { id: user } : null }, error: user ? null : { message: "bad jwt" } }),
    },
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: (column: string, value: string) => {
          calls.filters.push([table, column, value]);
          return query;
        },
        maybeSingle: async () => {
          calls.events.push(`read ${table}`);
          if (scenario.readError) return { data: null, error: { message: "down" } };
          if (table === "rider_ride_profiles") {
            return { data: scenario.profile === false ? null : { ride_type: "tricycle" }, error: null };
          }
          return { data: scenario.previous ? { storage_path: scenario.previous } : null, error: null };
        },
      };
      return query;
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string) => {
          calls.uploaded.push(`${bucket}:${path}`);
          return { error: scenario.uploadError ? { message: "full" } : null };
        },
        remove: async (paths: string[]) => {
          calls.removed.push(...paths);
          return { error: scenario.removeError ? { message: "gone wrong" } : null };
        },
      }),
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.events.push("record");
      calls.rpc.push([name, args]);
      return scenario.recordError
        ? { data: null, error: scenario.recordError }
        : { data: PERMIT_ID, error: null };
    },
  };

  const deps = {
    env: { supabaseUrl: "https://abcd.supabase.co", anonKey: "anon", serviceRoleKey: "service" },
    createClient: (_url: string, _key: string, options?: { global?: { headers: { Authorization: string } } }) => {
      calls.authorization ||= options?.global?.headers.Authorization ?? "";
      return client;
    },
    decode: async (): Promise<DecodedImage> => ({
      bitmap: { width: 800, height: 600 },
      resize: () => {},
      getBuffer: async () => new Uint8Array([1, 2, 3]),
    }),
    uuid: () => UUID,
    log: (message: string) => void calls.logs.push(message),
  };
  return { deps, calls };
}

function post(body: FormData = form({ file: photo() }), headers: Record<string, string> = { Authorization: "Bearer jwt" }) {
  return new Request("https://abcd.supabase.co/functions/v1/ride-permit-upload", { method: "POST", body, headers });
}

async function run(scenario: Scenario = {}, request = post()) {
  const { deps, calls } = setup(scenario);
  const response = await handleRidePermitUpload(request, deps);
  return { status: response.status, body: await response.json() as Record<string, unknown>, calls };
}

describe("handleRidePermitUpload", () => {
  it("stores the image and records it for the signed-in rider", async () => {
    const { status, body, calls } = await run();

    assert.equal(status, 200);
    assert.deepEqual(body, { id: PERMIT_ID, status: "pending" });
    assert.equal(calls.authorization, "Bearer jwt");
    assert.deepEqual(calls.uploaded, [`kyc-documents:${NEW_PATH}`]);
    const [name, args] = calls.rpc[0]!;
    assert.equal(name, "ride_permit_record_upload");
    assert.match(String(args.p_sha256), /^[0-9a-f]{64}$/);
    assert.deepEqual({ ...args, p_sha256: "" }, {
      p_rider_id: RIDER,
      p_ride_type: "tricycle",
      p_kind: "mtop",
      p_storage_path: NEW_PATH,
      p_mime: "image/jpeg",
      p_sha256: "",
      p_expires_on: "2027-06-30",
    });
    assert.deepEqual(calls.removed, []);
  });

  it("ignores a rider id sent in the form", async () => {
    const { calls } = await run({}, post(form({ file: photo(), rider_id: OTHER, p_rider_id: OTHER })));

    assert.equal(calls.rpc[0]![1].p_rider_id, RIDER);
    assert.ok(!JSON.stringify([calls.rpc, calls.uploaded, calls.filters]).includes(OTHER));
  });

  it("removes the permit's previous image, read before recording", async () => {
    const { status, calls } = await run({ previous: OLD_PATH });

    assert.equal(status, 200);
    assert.deepEqual(calls.removed, [OLD_PATH]);
    assert.ok(calls.events.indexOf("read rider_ride_permits") < calls.events.indexOf("record"));
    assert.deepEqual(calls.filters.filter(([table]) => table === "rider_ride_permits"), [
      ["rider_ride_permits", "rider_id", RIDER],
      ["rider_ride_permits", "ride_type", "tricycle"],
      ["rider_ride_permits", "kind", "mtop"],
    ]);
  });

  it("still succeeds, and logs, when the previous image can't be removed", async () => {
    const { status, calls } = await run({ previous: OLD_PATH, removeError: true });

    assert.equal(status, 200);
    assert.ok(calls.logs.some((line) => line.includes(OLD_PATH)));
  });

  it("answers 403 without a ride profile for that type, before storing anything", async () => {
    const { status, calls } = await run({ profile: false });

    assert.equal(status, 403);
    assert.deepEqual(calls.uploaded, []);
  });

  const failures: [string, Failure, number][] = [
    ["account not approved or deleted", { code: "42501", message: "Your rider account must be approved." }, 403],
    ["profile gone", { code: "P0001", message: "Apply for tricycle rides before uploading permits." }, 403],
    ["kind not required", { code: "P0001", message: "That permit isn't needed for tricycle rides." }, 409],
    ["KYC purge running", { code: "55006", message: "This rider's KYC documents are being removed." }, 409],
    ["expiry missing", { code: "P0001", message: "Enter the date this permit expires." }, 400],
    ["already expired", { code: "P0001", message: "This permit has already expired. Upload a current one." }, 400],
  ];
  for (const [label, recordError, expected] of failures) {
    it(`answers ${expected} (${label}) and removes only the new image`, async () => {
      const { status, body, calls } = await run({ previous: OLD_PATH, recordError });

      assert.equal(status, expected);
      assert.equal(body.error, recordError.message);
      assert.deepEqual(calls.removed, [NEW_PATH]);
    });
  }

  it("hides an unexpected database error and removes the new image", async () => {
    const { status, body, calls } = await run({ recordError: { code: "23514", message: "violates check" } });

    assert.equal(status, 502);
    assert.ok(!String(body.error).includes("violates"));
    assert.deepEqual(calls.removed, [NEW_PATH]);
  });

  it("keeps both images when it can't tell whether the record was saved", async () => {
    const { status, calls } = await run({ previous: OLD_PATH, recordError: { code: "", message: "timeout" } });

    assert.equal(status, 502);
    assert.deepEqual(calls.removed, []);
  });

  it("matches messages the migration really raises", () => {
    const sql = readFileSync(
      new URL("../../migrations/20260121090000_pasakay_ride_permits.sql", import.meta.url),
      "utf8",
    );
    assert.ok(sql.includes("'Apply for % rides before uploading permits.'"));
    assert.ok(sql.includes("'That permit isn''t needed for % rides.'"));
  });

  it("answers 400 for a bad form or image, storing nothing", async () => {
    for (const body of [
      form({ file: photo(), kind: "selfie" }),
      form(),
      form({ file: new File(["%PDF-1.7"], "permit.jpg") }),
      form({ file: new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.jpg") }),
    ]) {
      const { status, calls } = await run({}, post(body));
      assert.equal(status, 400);
      assert.deepEqual(calls.uploaded, []);
    }
    const notMultipart = new Request("https://x.test", {
      method: "POST",
      body: "nope",
      headers: { Authorization: "Bearer jwt" },
    });
    assert.equal((await run({}, notMultipart)).status, 400);
  });

  it("answers 401 without a valid token", async () => {
    assert.equal((await run({}, post(undefined, {}))).status, 401);
    assert.equal((await run({ user: null })).status, 401);
  });

  it("answers 502 when the database or storage is down, recording nothing", async () => {
    for (const scenario of [{ readError: true }, { uploadError: true }]) {
      const { status, calls } = await run(scenario);
      assert.equal(status, 502);
      assert.deepEqual(calls.rpc, []);
    }
  });

  it("answers OPTIONS, refuses other methods and a missing configuration", async () => {
    const url = "https://x.test";
    const { deps } = setup();
    assert.equal((await handleRidePermitUpload(new Request(url, { method: "OPTIONS" }), deps)).status, 200);
    assert.equal((await handleRidePermitUpload(new Request(url), deps)).status, 405);
    const unconfigured = { ...deps, env: { ...deps.env, serviceRoleKey: undefined } };
    assert.equal((await handleRidePermitUpload(post(), unconfigured)).status, 500);
  });
});
