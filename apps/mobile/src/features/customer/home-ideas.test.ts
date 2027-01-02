import { describe, expect, it } from "vitest";

import { findIdea, ideasFor } from "./home-ideas";

/** An hour of the day in the Philippines. */
const at = (hour: number, minute = 0) => new Date(Date.UTC(2027, 0, 2, hour - 8, minute));

describe("ideasFor", () => {
  it.each([
    [5, 0, "breakfast"],
    [9, 59, "breakfast"],
    [10, 0, "lunch"],
    [14, 0, "merienda"],
    [17, 0, "dinner"],
    [21, 0, "snacks"],
    [0, 30, "snacks"],
    [4, 59, "snacks"],
  ])("at %i:%i Philippine time starts with %s", (hour, minute, first) => {
    expect(ideasFor(at(hour, minute)).ideas[0]?.id).toBe(first);
  });

  it("always offers what is needed at any hour", () => {
    expect(ideasFor(at(12)).ideas.map((i) => i.id)).toEqual(["lunch", "essentials", "medicine", "baby"]);
  });
});

describe("findIdea", () => {
  it("finds an idea from a link, and ignores anything else", () => {
    expect(findIdea("lunch")?.category).toBe("food");
    for (const bad of ["nope", "toString", undefined, ["lunch"]]) expect(findIdea(bad)).toBeNull();
  });
});
