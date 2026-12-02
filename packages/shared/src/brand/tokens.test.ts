import { describe, expect, it } from "vitest";
import { brandColors, onBrandColor, serviceColors } from "./tokens";

describe("brand tokens (ADR-024)", () => {
  it("uses the Sunset Coral palette", () => {
    expect(brandColors).toMatchObject({
      electricBlue: "#3760F8",
      sunsetCoral: "#FF7A59",
      graphiteNavy: "#12141F",
      lavenderMist: "#DAD9FB",
    });
  });

  it("gives each service its own accent", () => {
    expect(new Set(Object.values(serviceColors)).size).toBe(Object.keys(serviceColors).length);
  });

  it("always puts Graphite Navy text on Sunset Coral", () => {
    expect(onBrandColor.sunsetCoral).toBe(brandColors.graphiteNavy);
  });
});
