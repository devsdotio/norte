// Runs supabase/tests/*.sql against the LINKED hosted project without Docker,
// inside a transaction that is never committed — nothing is written.
//
//   node scripts/test-db-hosted.mjs [--yes] [--with-migration <file>]... [test file]...
//
// --yes: passed to the CLI, which asks for consent before running SQL on a project marked production
// (agents can't answer that prompt). Only after the developer has said yes.
//
// Each run is one request to `supabase db query --linked`: BEGIN, the given
// (not yet applied) migrations, the test body, then a summary row. The request
// ends without COMMIT, so Postgres rolls everything back (checked: the
// transaction id reports `aborted` afterwards). Unapplied migrations can be
// tested this way before they are pushed.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

const args = process.argv.slice(2);
const migrations = [];
const files = [];
let yes = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--yes") yes = true;
  else if (args[i] === "--with-migration") migrations.push(args[++i]);
  else files.push(args[i]);
}
const tests = files.length
  ? files
  : readdirSync("supabase/tests")
      .filter((f) => f.endsWith(".sql"))
      .map((f) => `supabase/tests/${f}`);

// This pgTAP build keeps no results table, so each assertion's TAP line is
// saved in a temp table (`tap_out`) and the last statement summarises it.
const ASSERTION = /^select ((?:is|isnt|ok|throws_ok|throws_like|lives_ok|results_eq)\()/gm;
const SETUP = [
  "create temp table tap_out (n serial, line text);",
  "grant all on tap_out to public;",
  "grant all on sequence tap_out_n_seq to public;",
].join("\n");
const SUMMARY = `
reset role;
select json_build_object(
  'total', (select count(*) from tap_out),
  'failed', (select count(*) from tap_out where line like 'not ok%'),
  'failures', (select coalesce(json_agg(split_part(line, chr(10), 1) order by n), '[]'::json)
               from tap_out where line like 'not ok%')
)::text as summary;
`;

const quiet = (text) =>
  text
    .split("\n")
    .filter((l) => !/npm warn|new version|We recommend|Initialising login role/.test(l))
    .join("\n");

let failedFiles = 0;
for (const file of tests) {
  const body = readFileSync(file, "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/^\s*begin;\s*$/m, "")
    .replace(/select \* from finish\(\);\s*rollback;\s*$/m, "");
  if (/^\s*(commit|end)\s*;/im.test(body)) throw new Error(`${file} commits; refusing to run it on hosted`);
  const tapped = body.replace(ASSERTION, "insert into tap_out (line) select $1");
  const sql = ["begin;", SETUP, ...migrations.map((m) => readFileSync(m, "utf8")), tapped, SUMMARY].join("\n");

  let out;
  try {
    out = execFileSync("npx", ["supabase", "db", "query", "--linked", ...(yes ? ["--yes"] : [])], {
      input: sql,
      shell: true,
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: 32 << 20,
    }).toString();
  } catch (e) {
    failedFiles++;
    console.log(`ERROR ${file}\n${quiet((e.stdout?.toString() ?? "") + (e.stderr?.toString() ?? "")).slice(0, 1500)}`);
    continue;
  }
  const m = /"summary":\s*"((?:\\.|[^"\\])*)"/.exec(out);
  // Newer supabase CLI prints the row as a table cell: `"summary"` and the JSON object in two columns.
  const table = m
    ? null
    : /\{\s*"total"\s*:\s*\d+\s*,\s*"failed"\s*:\s*\d+\s*,\s*"failures"\s*:\s*\[(?:[^\]]*)\]\s*\}/.exec(out);
  if (!m && !table) {
    failedFiles++;
    console.log(`ERROR ${file}: no summary\n${quiet(out).slice(0, 800)}`);
    continue;
  }
  const s = m ? JSON.parse(JSON.parse(`"${m[1]}"`)) : JSON.parse(table[0]);
  if (s.failed > 0 || s.total === 0) failedFiles++;
  console.log(`${s.failed === 0 && s.total > 0 ? "ok  " : "FAIL"} ${file}: ${s.total - s.failed}/${s.total}`);
  for (const f of s.failures) console.log(`     ${f}`);
}
process.exit(failedFiles ? 1 : 0);
