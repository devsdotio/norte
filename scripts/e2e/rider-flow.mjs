// F1.8 end to end over HTTP: GoTrue OTP, PostgREST, kyc-upload, Storage.
//
// Creates users, so it only runs against a FRESH local stack:
//   SUPABASE_WORKDIR=<dir> SUPABASE_DB_CONTAINER=supabase_db_<project> pnpm test:e2e
// Defaults to this repo's stack. See docs/TESTING.md.
import { ALL_KINDS, KINDS, api, check, failures, freshStack, login, riderRow as rider, rpc, srpc, stack, upload, vehicleArgs as veh } from "./lib.mjs";
const { anon: ANON, service: SERVICE, psql } = stack();
freshStack("select count(*) from public.rider_profiles");

const anon = await rpc(ANON, "release_errand_float", { p_errand_id: crypto.randomUUID() });
check("signed-out call to release_errand_float refused", anon.status >= 400, JSON.stringify(anon));

const r1 = await login("639171234567"), r2 = await login("639171234568"), ad = await login("639171234569");
psql(`update public.profiles set role = 'admin' where id = '${ad.id}'`);

check("upload before registering refused", (await upload(r1.t, "selfie", 9)).status === 409);
check("self-insert approved refused", (await api("/rest/v1/rider_profiles", { token: r1.t, body: { profile_id: r1.id, vehicle_tier: 4, kyc_status: "approved" } })).status === 403);
let x = await rpc(r1.t, "rider_register", { p_vehicle_tier: 2 }); check("register", x.status === 200, JSON.stringify(x));
x = await rpc(r1.t, "rider_accept_kyc_consent", { p_version: "2026-12-01" }); check("consent", x.status < 300, JSON.stringify(x));
x = await rpc(r1.t, "rider_save_identity", { p_first_name: "Juan", p_middle_name: null, p_last_name: "Cruz", p_birthdate: "1990-01-01", p_government_id_type: "philsys", p_government_id_number: "1234-5678-9012" }); check("identity", x.status < 300, JSON.stringify(x));
x = await rpc(r1.t, "rider_save_vehicle", veh("GAB 1234", "N01-23-456789")); check("vehicle", x.status < 300, JSON.stringify(x));
for (const [i, k] of KINDS.entries()) { x = await upload(r1.t, k, 20 + i); check("upload " + k, x.status === 200, JSON.stringify(x)); }
x = await rpc(r1.t, "rider_submit_kyc"); check("submit refused without the unit photo", x.status >= 400 && /vehicle_photo/.test(x.j.message), JSON.stringify(x));
x = await upload(r1.t, "vehicle_photo", 30); check("upload vehicle_photo", x.status === 200, JSON.stringify(x));
x = await upload(r1.t, "selfie", 99); check("retake selfie", x.status === 200, JSON.stringify(x));
x = await upload(r1.t, "selfie", 7, 4000, 3000); check("full-size phone photo refused before decoding", x.status === 413, JSON.stringify(x));
x = await upload(r1.t, "selfie", 8, 1280, 960); check("app-sized photo accepted", x.status === 200, JSON.stringify(x));
const objs = psql("select count(*) from storage.objects where bucket_id = 'kyc-documents' and name like '" + r1.id + "/%'");
check("retake leaves one object per document", objs === String(ALL_KINDS.length), objs);
const own = await api("/rest/v1/rider_kyc_documents?select=kind,mime_type,review_status,review_note,uploaded_at&rider_id=eq." + r1.id, { token: r1.t, method: "GET" });
check("app's document query works", own.j.length === ALL_KINDS.length, JSON.stringify(own));
check("rider cannot read reviewer", (await api("/rest/v1/rider_kyc_documents?select=reviewed_by", { token: r1.t, method: "GET" })).status === 403);
x = await rpc(r1.t, "rider_submit_kyc"); check("submit", x.status < 300, JSON.stringify(x));
check("upload while under review refused", (await upload(r1.t, "selfie", 5)).status === 409);

// second account, same ID
await rpc(r2.t, "rider_register", { p_vehicle_tier: 2 }); await rpc(r2.t, "rider_accept_kyc_consent", { p_version: "1" });
await rpc(r2.t, "rider_save_identity", { p_first_name: "Juan", p_middle_name: null, p_last_name: "Cruz", p_birthdate: "1990-01-01", p_government_id_type: "passport", p_government_id_number: "123456789O12" });
await rpc(r2.t, "rider_save_vehicle", veh("NEW 9999", "N99-99-999999"));
for (const [i, k] of ALL_KINDS.entries()) await upload(r2.t, k, 60 + i);
x = await rpc(r2.t, "rider_submit_kyc"); check("second account with the same ID blocked", x.status === 409 && /already registered/.test(x.j.message), JSON.stringify(x));

// admin queue embed used by web-admin
const q = await api("/rest/v1/rider_profiles?select=profile_id,vehicle_tier,kyc_status,created_at,kyc_submitted_at,kyc_status_note,rider_identities(first_name,middle_name,last_name,birthdate,government_id_type,government_id_number),profiles!rider_profiles_profile_id_fkey(display_name,phone)&kyc_status=in.(pending,resubmit,rejected)", { token: SERVICE, key: SERVICE, method: "GET" });
check("admin queue query", q.status === 200 && q.j[0]?.rider_identities?.first_name === "Juan" && q.j[0]?.profiles?.display_name === "Juan Cruz", JSON.stringify(q));
const sub = q.j[0].kyc_submitted_at;
for (const k of ALL_KINDS) { x = await srpc("admin_review_kyc_document", { p_admin_id: ad.id, p_rider_id: r1.id, p_kind: k, p_approve: true, p_note: null, p_submitted_at: sub }); if (x.status >= 300) check("review " + k, false, JSON.stringify(x)); }
check("rider cannot call admin RPC", (await rpc(r1.t, "admin_set_rider_status", { p_admin_id: ad.id, p_rider_id: r1.id, p_status: "approved" })).status >= 400);
x = await srpc("admin_set_rider_status", { p_admin_id: ad.id, p_rider_id: r1.id, p_status: "approved", p_note: null, p_submitted_at: sub }); check("approve", x.status < 300, JSON.stringify(x));
const z = (await api("/rest/v1/service_zones?slug=eq.bogo-city&select=id", { token: r1.t, method: "GET" })).j[0].id;
check("draft rider cannot go online", (await rpc(r2.t, "rider_set_online", { p_online: true, p_zone_id: z, p_lng: 124, p_lat: 11.05 })).status === 403);
// ADR-028: no commission credit, no going online; ops adds credit with a reason.
x = await rpc(r1.t, "rider_set_online", { p_online: true, p_zone_id: z, p_lng: 124, p_lat: 11.05 }); check("rider without credit cannot go online", x.status >= 400 && /credit/i.test(JSON.stringify(x.j)), JSON.stringify(x));
check("rider cannot give themselves credit", (await rpc(r1.t, "admin_adjust_rider_credit", { p_admin_id: ad.id, p_rider_id: r1.id, p_amount_centavos: 100000, p_reason: "free credit please" })).status >= 400);
x = await srpc("admin_adjust_rider_credit", { p_admin_id: ad.id, p_rider_id: r1.id, p_amount_centavos: 100000, p_reason: "e2e: starting credit" }); check("ops adds credit", x.status < 300, JSON.stringify(x));
x = await rpc(r1.t, "rider_set_online", { p_online: true, p_zone_id: z, p_lng: 124, p_lat: 11.05 }); check("approved rider goes online", x.j.online === true, JSON.stringify(x));
check("upload after approval refused", (await upload(r1.t, "selfie", 5)).status === 409);
check("rename after approval refused", (await api("/rest/v1/profiles?id=eq." + r1.id, { token: r1.t, method: "PATCH", body: { display_name: "X" } })).status === 403);
check("still approved", (await rider(r1.id)).kyc_status === "approved");
// race: two accounts submit the same fresh ID at once
await rpc(r2.t, "rider_save_identity", { p_first_name: "Ana", p_middle_name: null, p_last_name: "Lim", p_birthdate: "1992-01-01", p_government_id_type: "passport", p_government_id_number: "RACE7777" });
const r3 = await login("639171234570");
await rpc(r3.t, "rider_register", { p_vehicle_tier: 1 }); await rpc(r3.t, "rider_accept_kyc_consent", { p_version: "1" });
await rpc(r3.t, "rider_save_identity", { p_first_name: "Bea", p_middle_name: null, p_last_name: "Lim", p_birthdate: "1992-01-01", p_government_id_type: "passport", p_government_id_number: "race-7777" });
await upload(r3.t, "government_id", 101); await upload(r3.t, "selfie", 102); await upload(r3.t, "vehicle_photo", 103);
const race = await Promise.all([rpc(r2.t, "rider_submit_kyc"), rpc(r3.t, "rider_submit_kyc")]);
check("concurrent submits: exactly one wins", race.filter((r) => r.status < 300).length === 1, JSON.stringify(race));
const failed = failures();
console.log(failed ? `${failed} FAILED` : "ALL OK");
process.exit(failed ? 1 : 0);
