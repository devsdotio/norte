// Generates the shared <-> SQL fare parity cases (see packages/shared/src/test/gen-fare-cases.ts).
//   node scripts/gen-fare-cases.mjs           write the JSON + SQL files
//   node scripts/gen-fare-cases.mjs --check   exit 1 if either file on disk differs (CI drift guard)
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const shared = new URL("../packages/shared/", import.meta.url);
const tsx = createRequire(new URL("package.json", shared)).resolve("tsx/cli");
const entry = fileURLToPath(new URL("src/test/gen-fare-cases.ts", shared));
const run = spawnSync(process.execPath, [tsx, entry, ...process.argv.slice(2)], { stdio: "inherit" });
process.exit(run.status ?? 1);
