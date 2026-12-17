// Seeds a fresh local Supabase stack for the browser and device tests (nightly-e2e.yml):
// web-admin Playwright (apps/web-admin/e2e) and the Android Maestro flows read the same file.
//
//   node scripts/e2e/seed-devices.mjs
//   SUPABASE_WORKDIR=<dir> SUPABASE_DB_CONTAINER=supabase_db_<project> SUPABASE_CLI=<cmd>
//
// Creates:
//   - an admin who signs in with email + password (web-admin login). Generated per run and written
//     only to scripts/e2e/.seed.json (git-ignored); never printed;
//   - a pending rider with complete KYC submitted (KYC queue);
//   - a customer with one delivered Padeliver errand (Customers: suspend / reinstate);
//   - two open "to settle" cases: Pabilis the rider cancelled after the receipt (Errands; two, so the
//     Playwright retry still finds an open one);
//   - for the device tests, users on the [auth.sms.test_otp] phones, signed in by OTP like the app:
//     customer 639171234567, ready rider 639171234568, Padeliver customer 639171234569.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

import { api, completeCustomerProfile, freshStack, login, makeCustomer, makePendingRider, makeReadyRider, readyRider, rpc, srpc, stack } from "./lib.mjs";
import { advance, cancelCase, dropoffProof, doorDue, errand, must, order, pickAndAccept, receipt } from "./flows/errand.mjs";

const OUT = new URL("./.seed.json", import.meta.url);

// Seed-only users: 6399904 + slot. The test_otp phones are the devices' (supabase/config.toml).
const PHONES = {
  pendingRider: "639990400001",
  deliveryRider: "639990400002",
  deliveredCustomer: "639990400003",
  toSettleCustomerA: "639990400004",
  toSettleCustomerB: "639990400005",
  deviceCustomer: "639171234567",
  deviceRider: "639171234568",
  devicePadeliverCustomer: "639171234569",
};
const NAMES = {
  deliveredCustomer: "Seed Delivered Customer",
  toSettleCustomerA: "Seed No-show Customer A",
  toSettleCustomerB: "Seed No-show Customer B",
  deviceCustomer: "Device Customer",
  devicePadeliverCustomer: "Device Padeliver Customer",
};

/** OTP sign-in that throws (login() only logs a check). */
async function otpUser(phone) {
  const u = await login(phone);
  if (!u.t || !u.id) throw new Error(`OTP sign-in failed for ${phone}`);
  return u;
}

async function makeEmailAdmin() {
  const { service, psql } = stack();
  const email = `admin-${randomBytes(4).toString("hex")}@norte.test`;
  const password = randomBytes(18).toString("base64url");
  const c = await api("/auth/v1/admin/users", { token: service, key: service, body: { email, password, email_confirm: true } });
  if (c.status >= 300 || !c.j?.id) throw new Error(`admin user: HTTP ${c.status}`);
  psql(`update public.profiles set role = 'admin', display_name = 'Seed Admin' where id = '${c.j.id}'`);
  if (psql(`select role from public.profiles where id = '${c.j.id}'`) !== "admin") throw new Error("admin user: role not set");
  return { id: c.j.id, email, password };
}

async function main() {
  freshStack();

  const admin = await makeEmailAdmin();
  console.log("ok   admin (email + password, in .seed.json)");

  await makePendingRider(PHONES.pendingRider);
  console.log("ok   pending rider with KYC submitted");

  // One rider delivers the Padeliver, then shops for the Pabili and cancels after the receipt.
  const r = await makeReadyRider(PHONES.deliveryRider);

  const c1 = await makeCustomer(PHONES.deliveredCustomer, NAMES.deliveredCustomer);
  const e1 = await order(c1, { kind: "padeliver", mode: "customer_paid_seller", goods: 0, description: "seed delivered" });
  await pickAndAccept(c1, r, e1.id);
  await advance(r, e1.id, "picking_up");
  await advance(r, e1.id, "in_transit");
  await dropoffProof(r, e1.id);
  must("rider settles", await rpc(r.t, "rider_settle_errand", { p_errand_id: e1.id, p_cash_collected_centavos: doorDue(errand(e1.id), 0) }));
  must("errand delivered", { status: 200, j: errand(e1.id) }, errand(e1.id)?.status === "delivered");

  // Each case takes ₱90 off the rider's declared cash (₱1,500); the next float is ₱110.
  const caseIds = [];
  for (const key of ["toSettleCustomerA", "toSettleCustomerB"]) {
    const c = await makeCustomer(PHONES[key], NAMES[key]);
    const e = await order(c, { goods: 10000, description: "seed to settle" });
    await pickAndAccept(c, r, e.id);
    await advance(r, e.id, "purchasing");
    await receipt(r, e.id, 9000);
    // Riders can't cancel (20251222090000): ops cancels.
    must("ops cancels after the receipt", await srpc("admin_cancel_errand", { p_admin_id: admin.id, p_errand_id: e.id, p_note: "Seed: rider asked ops to cancel" }));
    must("open cancel case", { status: 200, j: cancelCase(e.id) }, cancelCase(e.id)?.status === "open");
    caseIds.push(cancelCase(e.id).id);
  }
  // Offline, so the device rider is the only one a device customer can pick.
  must("seed rider goes offline", await rpc(r.t, "rider_set_online", { p_online: false }));
  console.log("ok   delivered errand and two cases to settle");

  await completeCustomerProfile(await otpUser(PHONES.deviceCustomer), NAMES.deviceCustomer);
  await readyRider(await otpUser(PHONES.deviceRider), PHONES.deviceRider);
  await completeCustomerProfile(await otpUser(PHONES.devicePadeliverCustomer), NAMES.devicePadeliverCustomer);
  console.log("ok   device customer, rider and Padeliver customer");

  writeFileSync(OUT, JSON.stringify({
    adminEmail: admin.email,
    adminPassword: admin.password,
    customerPhone: PHONES.deviceCustomer,
    riderPhone: PHONES.deviceRider,
    padeliverCustomerPhone: PHONES.devicePadeliverCustomer,
    pendingRiderPhone: PHONES.pendingRider,
    // Shown on the KYC card (rider_save_identity in lib.mjs: "E2E" + phone digits).
    pendingRiderIdNumber: "E2E" + PHONES.pendingRider,
    deliveredCustomerName: NAMES.deliveredCustomer,
    deliveredCustomerPhone: PHONES.deliveredCustomer,
    toSettleCustomerNames: [NAMES.toSettleCustomerA, NAMES.toSettleCustomerB],
    toSettleCaseIds: caseIds,
  }, null, 2) + "\n", { mode: 0o600 });
  console.log("Seeded. Wrote scripts/e2e/.seed.json");
}

main().catch((e) => {
  console.error("Seed failed:", e?.message ?? e);
  process.exit(1);
});
