import { describe, expect, it } from "vitest";

import { categoryRequestPath, parseCategoryParam } from "./category-link";

describe("category shortcuts on Home", () => {
  it("opens the request form with the category", () => {
    expect(categoryRequestPath("pharmacy")).toBe("/request?category=pharmacy");
  });

  it("files palengke as other, like its stores", () => {
    expect(categoryRequestPath("palengke")).toBe("/request?category=other");
  });

  it("reads only a known category back", () => {
    expect(parseCategoryParam("food")).toBe("food");
    expect(parseCategoryParam("palengke")).toBeNull();
    expect(parseCategoryParam(undefined)).toBeNull();
    expect(parseCategoryParam(["food"])).toBeNull();
  });
});
