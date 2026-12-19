// Existing tests may be added to, not quietly removed (docs/TESTING.md).
//
// Compares every test title at the merge-base with the working tree. A title that
// disappeared (deleted, renamed, skipped) fails unless docs/team/TEST_CHANGES.md
// lists it, with a reason, in the same change. So does a Vitest / node:test test
// that kept its title but makes fewer assertions than before (a weakened test).
// A test whose body changed otherwise is listed as a warning when it isn't logged.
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

/** The source from `from` (just past the title) to the end of the test's callback body. */
function callbackBody(code, from) {
  const open = code.indexOf("{", from);
  if (open < 0) return code.slice(from);
  let depth = 0;
  let quote = null;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return code.slice(from, i + 1);
  }
  return code.slice(from);
}

const ASSERTION = /\bexpect(?:\.soft)?\s*\(|\bexpectTypeOf\s*\(|\bassert(?:\.\w+)?\s*\(/g;

/**
 * Vitest / node:test tests with their assertion count and whitespace-normalised body. SQL files are left out:
 * each pgTAP assertion is its own title already.
 */
export function testCases(path, source) {
  if (path.endsWith(".sql")) return [];
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const call =
    /(?<![\w.])(?:it|test)(?:\.(?:only|each)\s*(?:\((?:[^()]|\([^()]*\))*\))?)?\s*\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*)\1/g;
  const cases = [];
  for (const m of code.matchAll(call)) {
    const body = callbackBody(code, m.index + m[0].length);
    cases.push({
      title: m[2],
      assertions: (body.match(ASSERTION) ?? []).length,
      body: body.replace(/\s+/g, " ").trim(),
    });
  }
  return cases;
}

/** Tests present before and after (matched by title and occurrence) that now assert less, or changed at all. */
export function changedCases(before, after) {
  const seen = new Map();
  const key = (c) => {
    const n = (seen.get(c.title) ?? 0) + 1;
    seen.set(c.title, n);
    return `${c.title}\u0000${n}`;
  };
  const old = new Map(before.map((c) => [key(c), c]));
  seen.clear();
  const weakened = [];
  const edited = [];
  for (const c of after) {
    const was = old.get(key(c));
    if (!was) continue;
    if (c.assertions < was.assertions) weakened.push({ title: c.title, before: was.assertions, after: c.assertions });
    else if (c.body !== was.body) edited.push(c.title);
  }
  return { weakened, edited };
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

  const logged = (file, title) =>
    entries.some((line) => {
      const at = line.indexOf(`"${title}"`);
      const reason = line.slice(at + title.length + 2).replace(/^[\s·]+/, "");
      return at >= 0 && line.includes(file) && reason.length >= 10;
    });

  let before = 0;
  const problems = [];
  const weakenedProblems = [];
  const unloggedEdits = [];
  for (const file of files) {
    const old = testTitles(file, normalize(git("show", `${base}:${file}`)));
    before += old.length;
    const now = existsSync(file) ? testTitles(file, normalize(readFileSync(file, "utf8"))) : [];
    // `- YYYY-MM-DD · \`file\` · "title" · reason`
    for (const title of removedTitles(old, now)) {
      if (!logged(file, title)) problems.push(`${file}: "${title}"`);
    }
    if (existsSync(file)) {
      const { weakened, edited } = changedCases(
        testCases(file, normalize(git("show", `${base}:${file}`))),
        testCases(file, normalize(readFileSync(file, "utf8"))),
      );
      for (const w of weakened) {
        if (!logged(file, w.title)) weakenedProblems.push(`${file}: "${w.title}" (${w.before} → ${w.after} assertions)`);
      }
      for (const title of edited) if (!logged(file, title)) unloggedEdits.push(`${file}: "${title}"`);
    }
  }

  if (unloggedEdits.length > 0) {
    console.warn(`Warning: these existing tests changed and ${LOG} doesn't list them:\n  ${unloggedEdits.join("\n  ")}`);
    console.warn("If the change alters what the test checks, log it (docs/TESTING.md).\n");
  }
  if (problems.length > 0 || weakenedProblems.length > 0) {
    if (problems.length > 0) {
      console.error(`These tests were removed, renamed or skipped:\n  ${problems.join("\n  ")}`);
    }
    if (weakenedProblems.length > 0) {
      console.error(`These tests kept their title but make fewer assertions:\n  ${weakenedProblems.join("\n  ")}`);
    }
    console.error(`\nRestore them, or add a line per test to ${LOG} saying why.`);
    process.exit(1);
  }
  console.log(`OK: all ${before} existing tests are still in place.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
