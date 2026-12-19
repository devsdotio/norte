// Run with: node --test scripts/
import assert from "node:assert/strict";
import { test } from "node:test";

import { changedCases, removedTitles, testCases, testTitles } from "./check-tests.mjs";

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

test("counts each test's assertions inside its own body", () => {
  const source = `
    it("two", () => {
      const s = "{ not a brace }";
      expect(s).toBe(s);
      expect.soft(1).toBe(1);
    });
    test("node", () => { assert.equal(1, 1); assert(true); });
    it("none", () => {});
  `;
  assert.deepEqual(
    testCases("a.test.ts", source).map((c) => [c.title, c.assertions]),
    [["two", 2], ["node", 2], ["none", 0]],
  );
  assert.deepEqual(testCases("supabase/tests/a.test.sql", "select ok(true, 'x');"), []);
});

test("flags a test that kept its title but asserts less, and lists other edits", () => {
  const before = testCases("a.test.ts", `it("a", () => { expect(1).toBe(1); expect(2).toBe(2); }); it("b", () => { expect(1).toBe(1); });`);
  const after = testCases("a.test.ts", `it("a", () => { expect(1).toBe(1); }); it("b", () => { expect(1).toBe(2); }); it("c", () => {});`);
  assert.deepEqual(changedCases(before, after), {
    weakened: [{ title: "a", before: 2, after: 1 }],
    edited: ["b"],
  });
  assert.deepEqual(changedCases(before, before), { weakened: [], edited: [] });
});
