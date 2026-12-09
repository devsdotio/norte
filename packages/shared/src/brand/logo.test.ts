import { describe, expect, it } from "vitest";
import { logoMark, logoSvg, logoVariants } from "./logo";
import { brandColors } from "./tokens";

const palette = new Set<string>([
  ...Object.values(brandColors),
  "currentColor",
]);

describe("logo mark", () => {
  it("has a parseable viewBox with a positive size", () => {
    const parts = logoMark.viewBox.split(" ").map(Number);
    expect(parts).toHaveLength(4);
    expect(parts.every(Number.isFinite)).toBe(true);
    expect(parts[2]).toBeGreaterThan(0);
    expect(parts[3]).toBeGreaterThan(0);
    expect(logoMark.aspectRatio).toBeCloseTo(parts[2]! / parts[3]!);
  });

  it("has three closed, non-empty paths", () => {
    expect(Object.keys(logoMark.paths).sort()).toEqual([
      "base",
      "middle",
      "top",
    ]);
    for (const d of Object.values(logoMark.paths)) {
      expect(d).toMatch(/^M[\d.\- ]+C/);
      expect(d.trim().endsWith("Z")).toBe(true);
    }
  });

  it("has a positive outline length per layer", () => {
    expect(Object.keys(logoMark.lengths).sort()).toEqual(
      Object.keys(logoMark.paths).sort(),
    );
    for (const len of Object.values(logoMark.lengths)) {
      expect(Number.isInteger(len)).toBe(true);
      expect(len).toBeGreaterThan(0);
    }
  });

  it("places the meeting corner on the left of the mark, inside the viewBox", () => {
    const [, , w, h] = logoMark.viewBox.split(" ").map(Number);
    expect(logoMark.corner.x).toBeGreaterThan(0);
    expect(logoMark.corner.x).toBeLessThan(w! * 0.15);
    expect(logoMark.corner.y).toBeGreaterThan(h! * 0.4);
    expect(logoMark.corner.y).toBeLessThan(h! * 0.75);
  });

  it("keeps coordinates rounded to one decimal", () => {
    for (const d of Object.values(logoMark.paths)) {
      expect(d).not.toMatch(/\d\.\d{2,}/);
    }
  });
});

describe("logo variants (ADR-024 palette)", () => {
  it("only uses palette colours or currentColor", () => {
    for (const fills of Object.values(logoVariants)) {
      for (const fill of Object.values(fills))
        expect(palette.has(fill)).toBe(true);
    }
  });

  it("fills every layer in every variant", () => {
    for (const fills of Object.values(logoVariants)) {
      expect(Object.keys(fills).sort()).toEqual(["base", "middle", "top"]);
    }
  });

  it("is one colour in mono and never paints a layer the colour of its own surface", () => {
    expect(new Set(Object.values(logoVariants.mono))).toEqual(
      new Set(["currentColor"]),
    );
    expect(Object.values(logoVariants.onBlue)).not.toContain(
      brandColors.electricBlue,
    );
    expect(Object.values(logoVariants.onDark)).not.toContain(
      brandColors.graphiteNavy,
    );
    expect(Object.values(logoVariants.color)).not.toContain(brandColors.white);
  });

  it("is a single colour per surface (Electric Blue on light, white on blue and dark)", () => {
    expect(new Set(Object.values(logoVariants.color))).toEqual(
      new Set([brandColors.electricBlue]),
    );
    expect(new Set(Object.values(logoVariants.onBlue))).toEqual(
      new Set([brandColors.white]),
    );
    expect(new Set(Object.values(logoVariants.onDark))).toEqual(
      new Set([brandColors.white]),
    );
  });

  it("renders standalone SVG markup", () => {
    const svg = logoSvg("onDark", 48);
    expect(svg).toContain(`viewBox="${logoMark.viewBox}"`);
    expect(svg).toContain('height="48"');
    expect(svg.match(/<path /g)).toHaveLength(3);
  });
});
