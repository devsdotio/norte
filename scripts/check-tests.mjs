// Existing tests may be added to, not quietly removed (docs/TESTING.md).
//
// Compares every test title at the merge-base with the working tree. A title that
// disappeared (deleted, renamed, skipped) fails unless docs/team/TEST_CHANGES.md
// lists it, with a reason, in the same change.
//
//   node scripts/check-tests.mjs [base-ref]   (default: origin/main)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const LOG = "docs/team/TEST_CHANGES.md";
const isTest = (path) => /\.(test|spec)\.(ts|tsx|mjs)$|^supabase\/tests\/.*\.sql$/.test(path);

/** Titles of active tests; skipped and commented-out ones do not count. */
export function testTitles(path, source) {
  const titles = [];
  if (path.endsWith(".sql")) {
    const sql = source.replace(/^\s*--.*$/gm, "");
    // pgTAP: the description is the last argument of the assertion.
    const assertion =
      /^select (?:is|isnt|ok|throws_ok|throws_like|lives_ok|results_eq|set_eq|is_empty)\([\s\S]*?'((?:[^']|'')*)'\s*\)\s*(?:;|from unnest)/gm;
    for (const m of sql.replace(/^[ \t]+(?=select )/gm, "").matchAll(assertion)) {
      titles.push(m[1].replace(/''/g, "'"));
    }
    return titles;
  }
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const call =
    /(?<![\w.])(?:it|test)(?:\.(?:only|each)\s*(?:\((?:[^()]|\([^()]*\))*\))?)?\s*\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*)\1/g;
  for (const m of code.matchAll(call)) titles.push(m[2]);
  return titles;
}

function count(list) {
  const counts = new Map();
  for (const title of list) counts.set(title, (counts.get(title) ?? 0) + 1);
  return counts;
}

/** Titles with fewer copies in `after` than in `before`. */
export function removedTitles(before, after) {
  const now = count(after);
  return [...count(before)].filter(([title, n]) => (now.get(title) ?? 0) < n).map(([t]) => t);
}

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

function main() {
  const base = git("merge-base", process.argv[2] ?? "origin/main", "HEAD").trim();
  const files = git("ls-tree", "-r", "--name-only", base).split("\n").filter(isTest);
  const normalize = (text) => text.replace(/\r\n/g, "\n");
  const logBefore = git("ls-tree", "--name-only", base, LOG).trim()
    ? normalize(git("show", `${base}:${LOG}`)).split("\n")
    : [];
  const logNow = existsSync(LOG) ? normalize(readFileSync(LOG, "utf8")).split("\n") : [];
  // Only entries added by this change can excuse it.
  const entries = logNow.filter((line) => line.startsWith("- ") && !logBefore.includes(line));

  let before = 0;
  const problems = [];
  for (const file of files) {
    const old = testTitles(file, normalize(git("show", `${base}:${file}`)));
    before += old.length;
    const now = existsSync(file) ? testTitles(file, normalize(readFileSync(file, "utf8"))) : [];
    for (const title of removedTitles(old, now)) {
      // `- YYYY-MM-DD · \`file\` · "title" · reason`
      const excused = entries.some((line) => {
        const at = line.indexOf(`"${title}"`);
        const reason = line.slice(at + title.length + 2).replace(/^[\s·]+/, "");
        return at >= 0 && line.includes(file) && reason.length >= 10;
      });
      if (!excused) problems.push(`${file}: "${title}"`);
    }
  }

  if (problems.length > 0) {
    console.error(`These tests were removed, renamed or skipped:\n  ${problems.join("\n  ")}`);
    console.error(`\nRestore them, or add a line per test to ${LOG} saying why.`);
    process.exit(1);
  }
  console.log(`OK: all ${before} existing tests are still in place.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
