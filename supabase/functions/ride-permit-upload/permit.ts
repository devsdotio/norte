/**
 * Stores one passenger-ride permit photo (F4.1). The rider is always the JWT's user; the form carries only
 * ride_type, kind, expires_on and the file. ride_permit_record_upload() is the real gate (account, ride profile,
 * required kinds, expiry).
 *
 * No external dependencies: index.ts passes the client and decoder in; tested with `pnpm test:functions`.
 */
import { type DecodedImage, processKycImage } from "../_shared/kyc-image.ts";

const BUCKET = "kyc-documents";
const TAG = "[ride-permit-upload]";

/** Mirror RideType and RidePermitKind in @norte/shared; permit.test.ts compares them. */
export const RIDE_TYPES = ["tricycle", "motorcycle"] as const;
export const PERMIT_KINDS = [
  "mtop",
  "toda_membership",
  "operator_authorization",
  "ltfrb_registration",
  "professional_license",
  "vehicle_or",
  "vehicle_cr",
  "passenger_helmet",
  "ppai_insurance",
] as const;

export type ParsedPermit =
  | { ok: true; rideType: string; kind: string; expiresOn: string | null }
  | { ok: false; error: string };

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  // Date rolls 30 February over to March: it must read back unchanged.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function parsePermitForm(form: FormData): ParsedPermit {
  const rideType = String(form.get("ride_type") ?? "");
  if (!(RIDE_TYPES as readonly string[]).includes(rideType)) {
    return { ok: false, error: "Choose tricycle or motorcycle." };
  }
  const kind = String(form.get("kind") ?? "");
  if (!(PERMIT_KINDS as readonly string[]).includes(kind)) {
    return { ok: false, error: "Unknown permit kind." };
  }
  const expiresOn = String(form.get("expires_on") ?? "");
  if (expiresOn !== "" && !isDate(expiresOn)) {
    return { ok: false, error: "Enter the expiry date as YYYY-MM-DD." };
  }
  return { ok: true, rideType, kind, expiresOn: expiresOn || null };
}

export function permitStoragePath(userId: string, rideType: string, kind: string, uuid: string): string {
  return `${userId}/ride/${rideType}/${kind}/${uuid}.jpg`;
}

type DbError = { code?: string; message: string };
type Result<T> = PromiseLike<{ data: T; error: DbError | null }>;
type Query = {
  eq(column: string, value: string): Query;
  maybeSingle(): Result<Record<string, unknown> | null>;
};

/** The part of supabase-js used here. */
export type PermitClient = {
  auth: { getUser(): PromiseLike<{ data: { user: { id: string } | null }; error: unknown }> };
  from(table: string): { select(columns: string): Query };
  storage: {
    from(bucket: string): {
      upload(
        path: string,
        body: Uint8Array,
        options: { upsert: boolean; contentType: string },
      ): PromiseLike<{ error: { message: string } | null }>;
      remove(paths: string[]): PromiseLike<{ error: { message: string } | null }>;
    };
  };
  rpc(name: string, args: Record<string, unknown>): Result<unknown>;
};

export type PermitDeps = {
  env: { supabaseUrl?: string; anonKey?: string; serviceRoleKey?: string };
  createClient: (
    url: string,
    key: string,
    options: {
      global?: { headers: { Authorization: string } };
      auth: { persistSession: boolean; autoRefreshToken: boolean };
    },
  ) => PermitClient;
  decode: (bytes: Uint8Array) => Promise<DecodedImage>;
  uuid: () => string;
  log: (message: string) => void;
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

const SAVE_FAILED = "Could not save the photo. Try again.";

/** ride_permit_record_upload()'s refusals; its messages are written for the rider. */
function refusal({ code, message }: DbError): Response {
  if (code === "42501") return json({ error: message }, 403); // account not approved, or deleted
  if (code === "55006") return json({ error: message }, 409); // KYC purge running
  if (code !== "P0001") return json({ error: SAVE_FAILED }, 502);
  if (message.startsWith("Apply for ")) return json({ error: message }, 403);
  if (message.includes("isn't needed for")) return json({ error: message }, 409);
  return json({ error: message }, 400);
}

/** A leftover image must not fail the request; the KYC purge removes the folder later. */
async function removeObject(deps: PermitDeps, client: PermitClient, path: string): Promise<void> {
  try {
    const { error } = await client.storage.from(BUCKET).remove([path]);
    if (error) deps.log(`${TAG} could not remove ${path}: ${error.message}`);
  } catch {
    deps.log(`${TAG} could not remove ${path}`);
  }
}

export async function handleRidePermitUpload(request: Request, deps: PermitDeps): Promise<Response> {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const { supabaseUrl, anonKey, serviceRoleKey } = deps.env;
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "Upload service is not configured." }, 500);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Unauthorized." }, 401);

  const auth = { persistSession: false, autoRefreshToken: false };
  const userClient = deps.createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth,
  });
  const { data: userData, error: authError } = await userClient.auth.getUser();
  if (authError || !userData.user) return json({ error: "Unauthorized." }, 401);
  const userId = userData.user.id;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "Expected multipart form data." }, 400);
  }
  const permit = parsePermitForm(form);
  if (!permit.ok) return json({ error: permit.error }, 400);
  const { rideType, kind, expiresOn } = permit;

  const service = deps.createClient(supabaseUrl, serviceRoleKey, { auth });

  // Fail before decoding a large image; the RPC checks again under a lock.
  const profile = await service
    .from("rider_ride_profiles")
    .select("ride_type")
    .eq("rider_id", userId)
    .eq("ride_type", rideType)
    .maybeSingle();
  if (profile.error) return json({ error: SAVE_FAILED }, 502);
  if (!profile.data) return json({ error: `Apply for ${rideType} rides before uploading permits.` }, 403);

  const image = await processKycImage(form.get("file"), deps.decode);
  if (!image.ok) return json({ error: image.error }, 400);

  // Read before recording: the upsert replaces the path, and the old image must not stay.
  const current = await service
    .from("rider_ride_permits")
    .select("storage_path")
    .eq("rider_id", userId)
    .eq("ride_type", rideType)
    .eq("kind", kind)
    .maybeSingle();
  if (current.error) return json({ error: SAVE_FAILED }, 502);
  const previousPath = current.data?.storage_path;

  // A new object per capture: an upload can never overwrite evidence in place.
  const storagePath = permitStoragePath(userId, rideType, kind, deps.uuid());
  const { error: uploadError } = await service.storage
    .from(BUCKET)
    .upload(storagePath, image.bytes, { upsert: false, contentType: "image/jpeg" });
  if (uploadError) return json({ error: "Could not store the photo. Try again." }, 502);

  const { data: id, error: recordError } = await service.rpc("ride_permit_record_upload", {
    p_rider_id: userId,
    p_ride_type: rideType,
    p_kind: kind,
    p_storage_path: storagePath,
    p_mime: "image/jpeg",
    p_sha256: image.sha256,
    p_expires_on: expiresOn,
  });

  if (recordError) {
    // A SQLSTATE means Postgres rolled back. Without one (timeout, dropped
    // connection) the row may already point at this object, so keep it.
    if (/^[0-9A-Z]{5}$/.test(recordError.code ?? "")) await removeObject(deps, service, storagePath);
    else deps.log(`${TAG} record outcome unknown, kept ${storagePath}`);
    return refusal(recordError);
  }

  if (typeof previousPath === "string" && previousPath !== storagePath) {
    await removeObject(deps, service, previousPath);
  }

  return json({ id, status: "pending" });
}
