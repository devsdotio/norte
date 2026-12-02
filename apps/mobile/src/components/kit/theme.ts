import { Platform } from "react-native";

import { brandColors, graphiteColors, lightColors } from "@norte/shared";

/**
 * Theme for the light app screens (customer + rider). Colours come from the
 * shared brand tokens; spacing sits on a 4-pt base.
 *
 * Colour roles (ADR-024):
 *   Graphite Navy  text, headers, primary buttons
 *   Sunset Coral   the one call to action, progress, brand marks
 *   Electric Blue  selection and information (chosen chips, options, radios,
 *                  checkboxes, info icons, links), rider registration
 *   Lavender Mist  the surface behind a selection or a notice
 */
export const color = {
  ...lightColors,
  text: brandColors.graphiteNavy,
  white: brandColors.white,
  coral: brandColors.sunsetCoral,
  blue: brandColors.electricBlue,
  graphite: brandColors.graphiteNavy,
  graphiteRaised: graphiteColors.raised,
  graphiteBorder: graphiteColors.border,
  onGraphite: graphiteColors.textSubtle,
  onGraphiteMuted: graphiteColors.textMuted,
  /** Lavender Mist, the brand's light surface. */
  lavender: brandColors.lavenderMist,
  /** A light Lavender Mist tint for calm, informational surfaces. */
  lavenderSoft: "#EFEEFD",
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

/** Generous, soft corners (soft 3D look); xl is for header and tab bar edges. */
export const radius = {
  sm: 14,
  md: 18,
  lg: 24,
  xl: 32,
  pill: 999,
} as const;

/**
 * Figtree, the brand typeface, loaded in app/_layout.tsx. Each weight is its
 * own family: set `fontFamily` from here and never `fontWeight` (Android
 * ignores or fakes weights on custom fonts).
 */
export const font = {
  regular: "Figtree_400Regular",
  medium: "Figtree_500Medium",
  semibold: "Figtree_600SemiBold",
  bold: "Figtree_700Bold",
  extrabold: "Figtree_800ExtraBold",
} as const;

export const type = {
  display: { fontSize: 30, lineHeight: 34, fontFamily: font.extrabold, letterSpacing: -0.8 },
  title: { fontSize: 22, lineHeight: 28, fontFamily: font.bold, letterSpacing: -0.4 },
  section: { fontSize: 18, lineHeight: 24, fontFamily: font.bold, letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 22, fontFamily: font.medium },
  label: { fontSize: 15, lineHeight: 20, fontFamily: font.semibold },
  caption: { fontSize: 13, lineHeight: 18, fontFamily: font.medium },
  micro: { fontSize: 11, lineHeight: 14, fontFamily: font.bold, letterSpacing: 0.6 },
} as const;

/** Minimum touch target (iOS HIG 44pt). */
export const TOUCH = 44;

/*
 * Depth — soft 3D carried by the edges, not by shadows.
 * Every raised surface gets:
 *   - a faint rim ring that defines the edge,
 *   - a lit top lip and a shaded bottom lip (the bevel),
 *   - a soft inner shade along the lower curve,
 *   - a near-invisible ambient shadow (just enough to seat it on the page),
 * plus a top-to-bottom `sheen` gradient on the fill.
 * Graphite Navy = rgb(18 20 31), Sunset Coral = rgb(255 122 89).
 */
const INK = "18, 20, 31";
const CORAL = "255, 122, 89";
const CORAL_DEEP = "150, 45, 18";
const BLUE = "55, 96, 248";
const BLUE_DEEP = "20, 40, 150";

/** Bevel for light surfaces. */
const LIGHT_EDGE = [
  `inset 0 0 0 1px rgba(${INK}, 0.045)`,
  `inset 0 1.5px 0 rgba(255, 255, 255, 1)`,
  `inset 0 -1.5px 0 rgba(${INK}, 0.05)`,
  `inset 0 -10px 18px -12px rgba(${INK}, 0.09)`,
].join(", ");
/** Bevel for Graphite surfaces. */
const DARK_EDGE = [
  `inset 0 0 0 1px rgba(255, 255, 255, 0.05)`,
  `inset 0 1px 0 rgba(255, 255, 255, 0.1)`,
  `inset 0 -2px 0 rgba(0, 0, 0, 0.3)`,
  `inset 0 -14px 24px -16px rgba(0, 0, 0, 0.55)`,
].join(", ");
/** Bevel for Sunset Coral fills. */
const CORAL_EDGE = [
  `inset 0 1px 0 rgba(255, 255, 255, 0.55)`,
  `inset 0 -2px 0 rgba(${CORAL_DEEP}, 0.24)`,
  `inset 0 -12px 18px -12px rgba(${CORAL_DEEP}, 0.24)`,
].join(", ");
/** Bevel for Electric Blue fills. */
const BLUE_EDGE = [
  `inset 0 1px 0 rgba(255, 255, 255, 0.4)`,
  `inset 0 -2px 0 rgba(${BLUE_DEEP}, 0.3)`,
  `inset 0 -12px 18px -12px rgba(${BLUE_DEEP}, 0.3)`,
].join(", ");
/** Barely-there seat on the page. */
const AMBIENT = `0 1px 1px rgba(${INK}, 0.025), 0 6px 16px -12px rgba(${INK}, 0.06)`;

const fullDepth = {
  /** Resting card on the light page. */
  card: `${LIGHT_EDGE}, ${AMBIENT}`,
  /** Selected / lifted card. */
  lifted: `${LIGHT_EDGE}, 0 1px 2px rgba(${INK}, 0.03), 0 10px 22px -14px rgba(${INK}, 0.1)`,
  /** Floating bottom bar. */
  float: `${LIGHT_EDGE}, 0 1px 2px rgba(${INK}, 0.04), 0 10px 24px -16px rgba(${INK}, 0.1)`,
  /** Graphite header block: lit lower lip and a domed lower edge. */
  header: [
    // Bevelled lower lip: a lit rim over a dark seam, then a soft lit curve above it.
    `inset 0 -1.5px 0 rgba(255, 255, 255, 0.14)`,
    `inset 0 -3px 0 rgba(0, 0, 0, 0.35)`,
    `inset 0 -30px 36px -28px rgba(255, 255, 255, 0.16)`,
    `0 8px 18px -14px rgba(${INK}, 0.22)`,
  ].join(", "),
  /** Dark card. */
  darkCard: `${DARK_EDGE}, 0 6px 14px -12px rgba(${INK}, 0.12)`,
  /** Graphite button. */
  buttonPrimary: `${DARK_EDGE}, 0 4px 10px -8px rgba(${INK}, 0.2)`,
  /** Coral button. */
  buttonAccent: `${CORAL_EDGE}, 0 4px 12px -10px rgba(${CORAL}, 0.35)`,
  /** Outline button. */
  buttonOutline: `${LIGHT_EDGE}, 0 1px 1px rgba(${INK}, 0.03)`,
  /** Electric Blue fill: selected chips, checked boxes. */
  buttonBlue: `${BLUE_EDGE}, 0 4px 12px -10px rgba(${BLUE}, 0.4)`,
  /** Selected option card: lifted, with a blue rim. */
  selected: `${LIGHT_EDGE}, 0 0 0 1px rgba(${BLUE}, 0.12), 0 10px 22px -14px rgba(${BLUE}, 0.22)`,
  /** Coral badges / live dots. */
  coralGlow: `${CORAL_EDGE}, 0 4px 10px -8px rgba(${CORAL}, 0.3)`,
  /**
   * Docked bottom tab bar: a lit top lip over a faint rim, a soft inner shade
   * just under the lip so the top edge reads rounded, and a near-invisible lift.
   */
  tabBar: [
    `inset 0 1.5px 0 rgba(255, 255, 255, 1)`,
    `inset 0 0 0 1px rgba(${INK}, 0.045)`,
    `inset 0 10px 14px -12px rgba(${INK}, 0.06)`,
    `0 -1px 0 rgba(${INK}, 0.03)`,
    `0 -8px 20px -16px rgba(${INK}, 0.08)`,
  ].join(", "),
  /** Raised tile inside the graphite header. */
  tile: `${DARK_EDGE}, 0 4px 8px -6px rgba(0, 0, 0, 0.3)`,
  /** Small raised tile on light (icon wells, avatars, chips). */
  chip: `inset 0 0 0 1px rgba(${INK}, 0.04), inset 0 1.5px 0 rgba(255, 255, 255, 0.95), inset 0 -2px 5px rgba(${INK}, 0.07), 0 2px 5px -3px rgba(${INK}, 0.12)`,
  /** Recessed field on light: shaded top inner edge, lit bottom lip. */
  well: `inset 0 1.5px 3px rgba(${INK}, 0.08), inset 0 0 0 1px rgba(${INK}, 0.03), inset 0 -1px 0 rgba(255, 255, 255, 0.95)`,
  /** Recessed field on Graphite. */
  wellDark: `inset 0 2px 5px rgba(0, 0, 0, 0.35), inset 0 -1px 0 rgba(255, 255, 255, 0.05)`,
  none: "none",
} as const;

/** Split a box-shadow list on the commas between layers (not inside rgba()). */
function shadowLayers(value: string): string[] {
  const layers: string[] = [];
  let level = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "(") level++;
    else if (ch === ")") level--;
    else if (ch === "," && level === 0) {
      layers.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  layers.push(value.slice(start).trim());
  return layers.filter(Boolean);
}

/**
 * Android draws every blurred shadow layer with a blur effect, and dozens of
 * them on one screen cost frames while scrolling and when the keyboard
 * resizes the page. There the depth keeps its crisp edges (the rim and lit or
 * shaded lips, which carry the soft-3D look) and at most one soft outer
 * shadow, and drops the blurred inner shading.
 */
function liteShadow(value: string): string {
  if (value === "none") return value;
  const kept: string[] = [];
  let outerBlur: string | null = null;
  for (const layer of shadowLayers(value)) {
    const inset = layer.startsWith("inset");
    // "inset? x y blur spread color": the lengths come before the colour.
    const lengths = (layer.replace(/^inset\s+/, "").split(/\s+(?=rgba?\(|#)/)[0] ?? "").split(/\s+/);
    const blur = lengths[2] ? parseFloat(lengths[2]) : 0;
    if (blur === 0) kept.push(layer);
    else if (!inset) outerBlur = layer; // keep the last (widest) soft outer shadow
  }
  if (outerBlur) kept.push(outerBlur);
  return kept.length ? kept.join(", ") : "none";
}

type Depth = { [K in keyof typeof fullDepth]: string };

export const depth: Depth =
  Platform.OS === "android"
    ? (Object.fromEntries(
        Object.entries(fullDepth).map(([k, v]) => [k, liteShadow(v)]),
      ) as Depth)
    : fullDepth;

/**
 * Sheens: a faint top-to-bottom light falloff on a surface's fill, as if lit
 * from above. Use as `backgroundImage` next to the surface's backgroundColor.
 */
export const sheen = {
  /** White cards and bars: white at the top, a breath of grey at the foot. */
  light: "linear-gradient(180deg, #FFFFFF 0%, #FAFAFE 55%, #F2F1FB 100%)",
  /** Graphite surfaces: a soft lift at the top that fades out. */
  dark: "linear-gradient(180deg, rgba(255, 255, 255, 0.07) 0%, rgba(255, 255, 255, 0) 55%)",
  /** Electric Blue fills. */
  blue: "linear-gradient(180deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0) 60%)",
  /** Lavender selected surfaces. */
  lavender: "linear-gradient(180deg, #F7F6FF 0%, #EFEEFD 100%)",
  /** Coral fills. */
  coral: "linear-gradient(180deg, rgba(255, 255, 255, 0.2) 0%, rgba(255, 255, 255, 0) 60%)",
} as const;

/** @deprecated use `depth`; kept so older call sites keep a soft shadow. */
export const shadow = {
  card: { boxShadow: depth.card },
  float: { boxShadow: depth.float },
} as const;
