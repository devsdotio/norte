import { describe, expect, it } from "vitest";

import { appReturnUrl, isPayReturnPath, toSearchParams } from "./pay-return";
import { safeNextPath } from "./safe-redirect";

const ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";

function url(query: string): string {
  return appReturnUrl(new URLSearchParams(query));
}

describe("appReturnUrl", () => {
  it("keeps a valid top-up id", () => {
    expect(url(`topup=${ID}`)).toBe(`norte://credit?topup=${ID}`);
    expect(url(`topup=${ID.toUpperCase()}`)).toBe(`norte://credit?topup=${ID}`);
  });

  it("goes to the credit screen when there is no id", () => {
    expect(url("")).toBe("norte://credit");
    expect(url("topup=")).toBe("norte://credit");
  });

  it("drops anything that isn't a canonical UUID", () => {
    for (const query of [
      "topup=javascript:alert(1)",
      `topup=javascript:${ID}`,
      `topup=${ID}x`,
      `topup= ${ID}`,
      `topup=${ID}%0a`,
      `topup=${ID}%26next%3Dhttps://evil.com`,
      `topup=${ID.replace(/-/g, "")}`,
      `topup={${ID}}`,
      "topup=https://evil.com",
      "topup=%6a%61%76%61script:alert(1)",
    ]) {
      expect(url(query), query).toBe("norte://credit");
    }
  });

  it("drops other params and a repeated id", () => {
    expect(url(`topup=${ID}&next=https://evil.com`)).toBe(`norte://credit?topup=${ID}`);
    expect(url(`next=norte://other&redirect=javascript:alert(1)`)).toBe("norte://credit");
    expect(url(`topup=${ID}&topup=${ID}`)).toBe("norte://credit");
  });

  it("reads Next's searchParams, refusing arrays", () => {
    expect(appReturnUrl(toSearchParams({ topup: ID, other: undefined }))).toBe(`norte://credit?topup=${ID}`);
    expect(appReturnUrl(toSearchParams({ topup: [ID, ID] }))).toBe("norte://credit");
    expect(appReturnUrl(toSearchParams({}))).toBe("norte://credit");
  });
});

describe("isPayReturnPath", () => {
  it("is exactly the return page", () => {
    expect(isPayReturnPath("/pay/return")).toBe(true);
    expect(isPayReturnPath("/pay/return-anything")).toBe(false);
    expect(isPayReturnPath("/pay/return/x")).toBe(false);
    expect(isPayReturnPath("/pay")).toBe(false);
    expect(isPayReturnPath("/")).toBe(false);
  });
});

describe("safeNextPath (unchanged)", () => {
  it("still keeps same-site paths and refuses the rest", () => {
    expect(safeNextPath("/topups")).toBe("/topups");
    expect(safeNextPath("/pay/return")).toBe("/pay/return");
    expect(safeNextPath("//evil.com")).toBe("/");
    expect(safeNextPath("norte://credit")).toBe("/");
  });
});
