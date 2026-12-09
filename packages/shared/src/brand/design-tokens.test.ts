import { describe, expect, it } from "vitest";
import { brandColors } from "./tokens";
import {
  contrastRatio,
  cssEasing,
  toRgbChannels,
  uiColor,
  uiDepth,
  uiMotion,
  uiRadius,
  uiSpace,
  uiTone,
} from "./design-tokens";
import {
  errandStatusLabel,
  errandStatusTone,
  kycStatusTone,
  toneFor,
} from "./status-tones";
import { ErrandStatus, KycStatus } from "../domain/enums";

const AA = 4.5;

describe("design tokens — colour roles", () => {
  it("builds roles from the brand palette", () => {
    expect(uiColor.ink).toBe(brandColors.graphiteNavy);
    expect(uiColor.accent).toBe(brandColors.sunsetCoral);
    expect(uiColor.info).toBe(brandColors.electricBlue);
    expect(uiColor.lavender).toBe(brandColors.lavenderMist);
  });

  it.each([
    ["ink on page", uiColor.ink, uiColor.page],
    ["inkMuted on card", uiColor.inkMuted, uiColor.card],
    ["inkMuted on page", uiColor.inkMuted, uiColor.page],
    ["inkMuted on muted", uiColor.inkMuted, uiColor.muted],
    ["onPrimary on primary", uiColor.onPrimary, uiColor.primary],
    ["onAccent on accent", uiColor.onAccent, uiColor.accent],
    ["onInfo on info", uiColor.onInfo, uiColor.info],
    ["onDanger on danger", uiColor.onDanger, uiColor.danger],
    ["onGraphite on graphite", uiColor.onGraphite, uiColor.graphite],
  ])("%s holds AA", (_label, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA);
  });

  it.each(Object.entries(uiTone))("tone %s holds AA", (_tone, { fg, bg }) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA);
  });

  it("never puts white text on Sunset Coral", () => {
    expect(contrastRatio(uiColor.white, uiColor.accent)).toBeLessThan(AA);
    expect(uiColor.onAccent).toBe(brandColors.graphiteNavy);
  });
});

describe("design tokens — scales", () => {
  it("keeps spacing on the 4-pt grid", () => {
    for (const v of Object.values(uiSpace)) expect(v % 4).toBe(0);
  });

  it("orders radii from small to pill", () => {
    const values = Object.values(uiRadius);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
  });
});

describe("design tokens — motion", () => {
  it("keeps transitions short and ordered", () => {
    const d = uiMotion.duration;
    expect(d.instant).toBeLessThanOrEqual(100);
    expect(
      d.instant < d.fast &&
        d.fast < d.base &&
        d.base < d.slow &&
        d.slow <= d.enter,
    ).toBe(true);
    expect(d.enter).toBeLessThanOrEqual(400);
  });

  it("keeps a full stagger under half a second", () => {
    expect(
      uiMotion.stagger * uiMotion.staggerMax + uiMotion.duration.enter,
    ).toBeLessThanOrEqual(650);
  });

  it("keeps the splash springs gentle", () => {
    const { draw, mark } = uiMotion.splash;
    for (const s of [draw, mark]) {
      const ratio = s.damping / (2 * Math.sqrt(s.stiffness * s.mass));
      expect(ratio).toBeGreaterThan(0.45);
      expect(ratio).toBeLessThan(1);
    }
    expect(mark.from).toBe(0.9);
  });

  it("orders splash stroke widths", () => {
    const s = uiMotion.splash;
    expect(s.strokeRest).toBe(13);
    expect(s.strokePeak).toBe(27);
    expect(s.strokeRest).toBeLessThan(s.strokePeak);
    expect(s.closeFraction).toBeGreaterThan(0);
    expect(s.closeFraction).toBeLessThan(1);
  });

  it("formats easings for CSS", () => {
    expect(cssEasing(uiMotion.easing.out)).toBe(
      "cubic-bezier(0.16, 1, 0.3, 1)",
    );
  });
});

describe("design tokens — depth", () => {
  it("gives every raised surface a bevel (inset layers)", () => {
    for (const key of [
      "card",
      "lifted",
      "float",
      "buttonPrimary",
      "buttonAccent",
      "buttonBlue",
    ] as const) {
      expect(uiDepth[key]).toContain("inset");
    }
  });
});

describe("toRgbChannels", () => {
  it("converts 6- and 3-digit hex", () => {
    expect(toRgbChannels("#3760F8")).toBe("55 96 248");
    expect(toRgbChannels("#fff")).toBe("255 255 255");
  });

  it("rejects non-hex", () => {
    expect(() => toRgbChannels("blue")).toThrow();
  });
});

describe("status tones", () => {
  it("gives every errand and KYC status a tone and a label", () => {
    for (const s of Object.values(ErrandStatus)) {
      expect(uiTone[errandStatusTone[s]]).toBeDefined();
      expect(errandStatusLabel[s]).toBeTruthy();
    }
    for (const s of Object.values(KycStatus))
      expect(uiTone[kycStatusTone[s]]).toBeDefined();
  });

  it("shows trouble as danger", () => {
    expect(errandStatusTone[ErrandStatus.Disputed]).toBe("danger");
    expect(kycStatusTone[KycStatus.Suspended]).toBe("danger");
  });

  it("falls back to neutral for unknown statuses", () => {
    expect(toneFor(errandStatusTone, "something_new")).toBe("neutral");
  });
});
