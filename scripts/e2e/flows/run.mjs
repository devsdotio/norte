// Whole-flow HTTP tests: customer, rider and admin drive complete errands on a local stack, and each
// flow checks the money at the end (door total, commission, float, ledger), not only the status.
//
//   node scripts/e2e/flows/run.mjs                 all flows, in order
//   node scripts/e2e/flows/run.mjs pabili-cod      one flow
//   SUPABASE_WORKDIR=<dir> SUPABASE_DB_CONTAINER=supabase_db_<project> pnpm test:e2e:flows
//
// Runs after rider-flow.mjs and races.mjs in the same CI job, on the same stack: every check is scoped
// to the flow's own customer, rider and errands. Phones: 6399903 + flow slot + run tag + 2 digits, so
// a rerun on the same local stack picks an unused tag instead of colliding with earlier users.
// A setup error (a thrown fixture) fails that flow and the runner moves on to the next one.
import { check, failures, makeAdmin, stack } from "../lib.mjs";
import { Stop } from "./errand.mjs";

const FLOWS = ["pabili-cod", "pabili-pay-store", "padeliver", "cancel-to-settle", "over-cap-receipt", "suspend", "rider-release", "over-budget"];
const PHONES_PER_FLOW = 4;

const wanted = process.argv.slice(2);
const unknown = wanted.filter((f) => !FLOWS.includes(f));
if (unknown.length) {
  console.error(`Unknown flow: ${unknown.join(", ")}. Flows: ${FLOWS.join(", ")}`);
  process.exit(1);
}

const { psql } = stack();
/** Two-digit tag no earlier run on this stack used. */
function freeTag() {
  const start = Math.floor(Date.now() / 1000) % 100;
  for (let k = 0; k < 100; k++) {
    const tag = String((start + k) % 100).padStart(2, "0");
    if (psql(`select count(*) from auth.users where phone like '6399903_${tag}__'`) === "0") return tag;
  }
  throw new Error("No free phone tag left for 6399903xxxxx on this stack. Use a fresh stack.");
}
const tag = freeTag();
// slot: the flow's index in FLOWS (0–7); 9 is the runner's admin.
const phone = (slot, i) => `6399903${slot}${tag}${String(i).padStart(2, "0")}`;

let admin;
try {
  admin = await makeAdmin(phone(9, 0));
} catch (e) {
  check("flows: admin setup", false, String(e?.message ?? e));
  process.exit(1);
}

const results = [];
for (const name of wanted.length ? wanted : FLOWS) {
  const slot = FLOWS.indexOf(name);
  const phones = Array.from({ length: PHONES_PER_FLOW }, (_, i) => phone(slot, i + 1));
  console.log(`\n== ${name}`);
  const before = failures();
  try {
    const { default: flow } = await import(`./${name}.mjs`);
    await flow({ admin, phones });
  } catch (e) {
    // Stop: a step already failed and was counted; anything else is a setup error.
    if (e instanceof Stop) console.log(`     (stopped after: ${e.message})`);
    else check(`${name} setup`, false, String(e?.stack ?? e));
  }
  results.push([name, failures() - before]);
}

console.log("\nSummary");
for (const [name, n] of results) console.log(`  ${n ? "FAIL" : "ok  "} ${name}${n ? ` (${n} failed)` : ""}`);
const failed = failures();
console.log(failed ? `${failed} FAILED` : "ALL OK");
process.exit(failed ? 1 : 0);
