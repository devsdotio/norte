import { describe, expect, it } from "vitest";
import { brandColors, onBrandColor, serviceColors } from "./tokens";

describe("brand tokens (blueprint §8)", () => {
  it("uses the blueprint palette", () => {
    expect(brandColors).toMatchObject({
      electricBlue: "#3760F8",
      voltLime: "#D2FC5A",
      midnightInk: "#17161C",
      lavenderMist: "#DAD9FB",
    });
  });

  it("maps each service to its accent", () => {
    expect(serviceColors).toEqual({
      pabili: brandColors.voltLime,
      padeliver: brandColors.electricBlue,
      sakay: brandColors.lavenderMist,
      barkada: brandColors.midnightInk,
    });
  });

  it("always puts Midnight Ink text on Volt Lime", () => {
    expect(onBrandColor.voltLime).toBe(brandColors.midnightInk);
  });
});
