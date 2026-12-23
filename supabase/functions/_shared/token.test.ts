// Run: pnpm test:functions (node --test; Node 22.18+ strips the TypeScript).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { tokensMatch } from "./token.ts";

const TOKEN = "shared-token-0123456789abcdef";

describe("tokensMatch (shared)", () => {
  it("matches equal tokens only", async () => {
    assert.equal(await tokensMatch(TOKEN, TOKEN), true);
    assert.equal(await tokensMatch(TOKEN.slice(0, -1) + "x", TOKEN), false);
    assert.equal(await tokensMatch(TOKEN.slice(0, -1), TOKEN), false);
    assert.equal(await tokensMatch(TOKEN + "x", TOKEN), false);
    assert.equal(await tokensMatch("", TOKEN), false);
    assert.equal(await tokensMatch("", ""), true);
  });
});
