import { describe, expect, it } from "vitest";

import { parseRidersFilter, pageWindow, RIDERS_PER_PAGE, riderSearchOr, ridersHref } from "./riders-filter";

describe("parseRidersFilter", () => {
  it("reads a search, a KYC status and a page", () => {
    expect(parseRidersFilter({ q: "  Juan  dela Cruz ", status: "pending", page: "3" })).toEqual({
      q: "Juan dela Cruz",
      status: "pending",
      page: 3,
    });
  });

  it("drops what it doesn't know instead of passing it to a query", () => {
    expect(parseRidersFilter({ status: "approved;drop", page: "-2" })).toEqual({ q: null, status: null, page: 1 });
    expect(parseRidersFilter({ q: ["a", "b"], status: ["pending"], page: ["2"] })).toEqual({
      q: null,
      status: null,
      page: 1,
    });
    expect(parseRidersFilter({ page: "2.5" }).page).toBe(1);
    expect(parseRidersFilter({ page: "99999999" }).page).toBe(1000);
  });

  it("strips the characters that would break or widen the PostgREST filter", () => {
    expect(parseRidersFilter({ q: "a,b(c)*%d\\e:f\"g" }).q).toBe("abcdefg");
    expect(parseRidersFilter({ q: " ,,() " }).q).toBeNull();
    expect(parseRidersFilter({ q: "x".repeat(200) }).q).toHaveLength(60);
  });
});

describe("riderSearchOr", () => {
  it("matches the name, or the phone however it was typed", () => {
    expect(riderSearchOr("Juan")).toBe("display_name.ilike.*Juan*,phone.ilike.*Juan*");
    // 0917…, +63 917… and 63917… all find the same stored number.
    for (const typed of ["0917 123", "+63 917-123", "63917123"]) {
      expect(riderSearchOr(typed)).toBe(`display_name.ilike.*${typed}*,phone.ilike.*917123*`);
    }
  });
});

describe("pageWindow", () => {
  it("gives the row range of a page and whether there is one before and after", () => {
    expect(pageWindow(1, 120)).toEqual({ page: 1, from: 0, to: RIDERS_PER_PAGE - 1, lastPage: 3, hasPrev: false, hasNext: true });
    expect(pageWindow(3, 120)).toMatchObject({ from: 100, hasPrev: true, hasNext: false });
  });

  it("falls back to the last page when the asked one is past the end", () => {
    expect(pageWindow(9, 120)).toMatchObject({ page: 3, from: 100 });
    expect(pageWindow(4, 0)).toMatchObject({ page: 1, from: 0, lastPage: 1, hasNext: false });
  });
});

describe("ridersHref", () => {
  it("keeps the search and status and leaves out page 1", () => {
    expect(ridersHref({ q: "Juan", status: "pending", page: 1 })).toBe("/riders?q=Juan&status=pending");
    expect(ridersHref({ q: null, status: null, page: 2 })).toBe("/riders?page=2");
    expect(ridersHref({ q: null, status: null, page: 1 })).toBe("/riders");
  });
});
