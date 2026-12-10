// Real SMS path end to end on a local stack (F1.1, ADR-041), in log mode: nothing is texted.
//
//   node scripts/e2e/sms-hook.mjs --enable   before `supabase start`: turns the hook on in
//       supabase/config.toml and writes supabase/functions/.env (SMS_HOOK_MODE=log). Needs
//       SEND_SMS_HOOK_SECRETS in the environment, the same value `supabase start` then reads.
//       Edits the working tree: CI only, or revert by hand afterwards.
//   node scripts/e2e/sms-hook.mjs            after `supabase start`: a non-test number asks for a
//       code, Auth calls the send-sms function, the code is read from the function's log and
//       verified; a wrong code is refused; a test number still skips the hook.
//
//   SUPABASE_CLI=<cmd> SUPABASE_EDGE_CONTAINER=supabase_edge_runtime_<project>
import { spawnSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

if (process.argv.includes("--enable")) {
  const secret = process.env.SEND_SMS_HOOK_SECRETS;
  if (!/^v1,whsec_[A-Za-z0-9+/=]+$/.test(secret ?? "")) {
    throw new Error("Set SEND_SMS_HOOK_SECRETS=v1,whsec_<base64> first.");
  }
  const path = "supabase/config.toml";
  const before = readFileSync(path, "utf8");
  const after = before.replace(
    /^# \[auth\.hook\.send_sms\]\r?\n# enabled = true\r?\n# uri = (.*)\r?\n# secrets = (.*)$/m,
    "[auth.hook.send_sms]\nenabled = true\nuri = $1\nsecrets = $2",
  );
  if (after === before) throw new Error("No commented [auth.hook.send_sms] block found in " + path);
  writeFileSync(path, after);
  writeFileSync("supabase/functions/.env", `SEND_SMS_HOOK_SECRETS=${secret}\nSMS_HOOK_MODE=log\n`);
  console.log("send-sms hook enabled in log mode (config.toml + supabase/functions/.env)");
  process.exit(0);
}

const { api, check, failures } = await import("./lib.mjs");
const CONTAINER = process.env.SUPABASE_EDGE_CONTAINER ?? "supabase_edge_runtime_norte";

/** The function container's output; the runtime writes function logs to stdout or stderr. */
function containerLogs() {
  const r = spawnSync("docker", ["logs", CONTAINER], { encoding: "utf8" });
  if (r.error) throw r.error;
  return `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
}

/** The code log mode printed for this number, waiting up to `ms` for it. */
async function codeFromLogs(phone, ms = 20_000) {
  const pattern = new RegExp(`log mode: code for ${phone} is (\\d+)`, "g");
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const all = [...containerLogs().matchAll(pattern)];
    if (all.length) return all.at(-1)[1];
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

// A PH mobile that is not in [auth.sms.test_otp], new on every run.
const phone = `6399904${String(randomInt(0, 100_000)).padStart(5, "0")}`;

const asked = await api("/auth/v1/otp", { body: { phone, create_user: true } });
check("non-test number: Auth accepts the code request (hook answered)", asked.status === 200, JSON.stringify(asked));

const code = asked.status === 200 ? await codeFromLogs(phone) : null;
check("the send-sms function received the code from Auth", /^\d{6}$/.test(code ?? ""), `docker logs ${CONTAINER}`);
if (!code) {
  // Show what the function printed, so a failure says why (log mode only runs on CI/local stacks).
  const tail = containerLogs().split("\n").filter((l) => /send-sms|error|boot/i.test(l)).slice(-40);
  console.log(`--- ${CONTAINER} (send-sms lines) ---\n${tail.join("\n") || "(none)"}`);
}

if (code) {
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
  const refused = await api("/auth/v1/verify", { body: { phone, token: wrong, type: "sms" } });
  check("a wrong code is refused", refused.status >= 400 && !refused.j.access_token, JSON.stringify(refused));

  const verified = await api("/auth/v1/verify", { body: { phone, token: code, type: "sms" } });
  check(
    "the logged code signs the number in",
    verified.status === 200 && !!verified.j.access_token && verified.j.user?.phone === phone,
    JSON.stringify(verified),
  );
}

// Test numbers never reach the hook: Auth uses the fixed code and calls nothing.
const testPhone = "639171234570";
const testAsk = await api("/auth/v1/otp", { body: { phone: testPhone, create_user: true } });
const testVerify = await api("/auth/v1/verify", { body: { phone: testPhone, token: "123456", type: "sms" } });
check("test number still signs in with its fixed code", testAsk.status === 200 && !!testVerify.j.access_token, JSON.stringify([testAsk, testVerify.j]));
check("test number did not reach the hook", (await codeFromLogs(testPhone, 1_500)) === null);

if (failures()) {
  console.error(`${failures()} check(s) failed`);
  process.exit(1);
}
console.log("sms-hook: all checks passed");
