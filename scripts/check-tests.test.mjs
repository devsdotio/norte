// Run with: node --test scripts/
import assert from "node:assert/strict";
import { test } from "node:test";

import { removedTitles, testTitles } from "./check-tests.mjs";

test("reads vitest titles", () => {
  const source = `
    it("one", () => {});
    it.each([["a"], ["b"]])("each %s", () => {});
    test('two', () => {});
    visit("not a test");
  `;
  assert.deepEqual(testTitles("a.test.ts", source), ["one", "each %s", "two"]);
});

test("does not count skipped or commented-out tests", () => {
  const source = `it.skip("a", () => {});\n// it("b", () => {});\n/* it("c", () => {}); */`;
  assert.deepEqual(testTitles("a.test.ts", source), []);
});

test("reads pgTAP descriptions", () => {
  const source = `
    select is(1, 1, 'simple');
    select throws_ok(
      $$select 1$$,
      '42501', null, 'someone else''s row');
    -- select ok(true, 'commented out');
    select ok(x, f || ' is internal')
    from unnest(array['a']) as f;
  `;
  assert.deepEqual(testTitles("supabase/tests/a.test.sql", source).sort(), [
    " is internal",
    "simple",
    "someone else's row",
  ]);
});

test("finds removed, renamed and de-duplicated titles", () => {
  assert.deepEqual(removedTitles(["a", "b", "b"], ["a", "b", "c"]), ["b"]);
  assert.deepEqual(removedTitles(["a"], ["a", "new"]), []);
});
