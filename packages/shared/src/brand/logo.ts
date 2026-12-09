/**
 * Norte emblem (the stylised wing / "F"): three stacked layers, traced from the
 * master artwork into cubic beziers. Top wing and middle wing sweep over the base
 * drop; the thin swooshes between them are gaps, not strokes, so the background
 * shows through and every variant works on any surface.
 *
 * One colour per surface, like the original single-colour mark (ADR-024 palette):
 * - color:  Electric Blue on white / light surfaces
 * - onBlue: white on Electric Blue hero surfaces and the app icon
 * - onDark: white on Graphite Navy surfaces
 * - mono:   currentColor (receipts, stencils, inherits the text colour)
 * Static SVGs live in ./assets; apps render these paths with react-native-svg or inline SVG.
 */
import { brandColors } from "./tokens";

export const logoMark = {
  viewBox: "0 0 1472 1208",
  /** Intrinsic aspect ratio (width / height) of the viewBox. */
  aspectRatio: 1472 / 1208,
  /** Outline length of each path in viewBox units (measured with getTotalLength); used to draw the outline on. */
  lengths: { top: 3978, middle: 2762, base: 2512 },
  /**
   * The corner where the three pieces meet (left edge, where the middle and base tips touch the top wing), in viewBox
   * units. Each path starts at the point halfway round its outline from this corner, so an outline drawn from its
   * start in both directions at once closes exactly here (the launch splash does this).
   */
  corner: { x: 70, y: 719 },
  paths: {
    /** Top wing (largest sweep, left arc down to the shared tip). */
    top: "M1207.4 1.5C1249.8 1.8 1292.1 2 1334.5 2C1369.4 2 1439.2 -1.9 1469.8 3C1463.2 35.6 1444.7 67.7 1427.3 95.8C1402.3 136.3 1367.4 170.9 1327.8 197.2C1194 286.3 1036.3 265 884.5 265C767.4 265 624.2 253.7 511.6 283.1C230.1 356.5 50.7 604.4 44.9 891C22.9 863.7 5.6 753.8 1.9 714.5C-16.2 523.6 70.5 325.8 204.1 192.1C299.9 96.4 427.4 31.6 561.4 11.2C640.6 -0.8 719.7 1 799.5 1C892.2 1 984.8 1 1077.5 1C1120.8 1 1164.1 1.3 1207.4 1.5Z",
    /** Middle wing. */
    middle:
      "M1323.1 343.9C1319.4 372 1293 416.8 1276.9 440.8C1208.6 543 1109.3 597.6 988.5 609.1C926.7 615 864.5 610 802.5 610C683.5 610 564.5 610 445.5 610C350.5 610 245.1 601.3 160.8 653.3C134 669.8 114.2 692.7 93.4 715.5C95.9 702.9 102.9 689.5 108.2 677.3C138 609.2 176.4 566.6 231.2 517C322.2 434.6 432.6 378.6 553.4 355.4C648.8 337.1 746 342.7 842.5 344C907.5 344.9 972.5 344 1037.5 344C1107.8 344 1178.2 344 1248.5 344C1272.9 344 1299.1 340.6 1323.1 343.9Z",
    /** Base drop. */
    base: "M926.7 975.9C789.8 1189.6 512.8 1267.4 284.3 1153.2C225 1123.5 170.4 1082.8 127.9 1031.8C96.4 994.1 61.3 937.9 44.9 891C44.2 868.5 52.4 826.6 62.2 804.3C73.9 775.5 90.6 747.7 112.1 725.2C171.8 662.6 235.9 664 316.5 664C353.5 664 390.6 666.5 427.5 667C490.5 667.9 553.5 667 616.5 667C703.2 667 789.9 666 876.5 666C914.3 666 971.8 660.9 1007.5 669.8C1013.3 688.4 1013 711.9 1011.1 731.5C1003.7 809.8 980.4 882 941.8 950.7C937 959.3 931.9 967.7 926.7 975.9Z",
  },
} as const;

export type LogoLayer = keyof typeof logoMark.paths;
export type LogoFills = Readonly<Record<LogoLayer, string>>;

/** Fill per layer for each surface. Only palette colours or currentColor. */
export const logoVariants = {
  /** White or light (#F4F4FB) surfaces. */
  color: {
    top: brandColors.electricBlue,
    middle: brandColors.electricBlue,
    base: brandColors.electricBlue,
  },
  /** Electric Blue surfaces: mobile sign-in hero, app icon, splash. */
  onBlue: {
    top: brandColors.white,
    middle: brandColors.white,
    base: brandColors.white,
  },
  /** Graphite Navy surfaces. */
  onDark: {
    top: brandColors.white,
    middle: brandColors.white,
    base: brandColors.white,
  },
  /** Single colour; inherits the surrounding text colour. */
  mono: { top: "currentColor", middle: "currentColor", base: "currentColor" },
} as const satisfies Record<string, LogoFills>;

export type LogoVariant = keyof typeof logoVariants;

/** Standalone SVG markup for a variant (static assets, favicons, server-rendered HTML). */
export function logoSvg(variant: LogoVariant = "color", size?: number): string {
  const fills = logoVariants[variant];
  const dims =
    size === undefined
      ? ""
      : ` width="${Math.round(size * logoMark.aspectRatio)}" height="${size}"`;
  const layers = (Object.keys(logoMark.paths) as LogoLayer[])
    .map((k) => `<path fill="${fills[k]}" d="${logoMark.paths[k]}"/>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${logoMark.viewBox}"${dims}>${layers}</svg>`;
}
